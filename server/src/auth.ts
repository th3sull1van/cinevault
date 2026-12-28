/**
 * @module server/src/auth
 * Zero-dependency, pre-configured single-owner authentication for CineVault:
 * - Argon2id password verification (supports raw `$argon2id$...` or Docker-safe `b64:...` hashes)
 * - Constant-time username & HMAC comparisons (no user enumeration)
 * - In-memory per-IP brute-force rate limiting (5 failures / 15 min)
 * - Signed HttpOnly session cookies (`cinevault_session`)
 * - 12-hour scoped HMAC playback tokens for external native players (VLC, Infuse, M3U)
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AuthStatus, OwnerKind } from "../../shared/types";

export const SESSION_COOKIE_NAME = "cinevault_session";
const MAX_FAILED_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const MEDIA_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export interface AuthOptions {
  enabled?: boolean;
  username?: string;
  passwordHash?: string;
  password?: string;
  secret?: string;
  sessionDays?: number;
  trustProxy?: boolean;
}

interface SessionPayload {
  scope: "session";
  sub: string;
  exp: number;
}

interface MediaTokenPayload {
  scope: "media";
  ownerKind: OwnerKind;
  ownerId: number;
  exp: number;
}

type TokenPayload = SessionPayload | MediaTokenPayload;

export type LoginResult =
  | { ok: true; username: string }
  | {
      ok: false;
      code: "AUTH_NOT_CONFIGURED" | "RATE_LIMITED" | "INVALID_CREDENTIALS";
      status: 503 | 429 | 401;
      error: string;
      retryAfterSec?: number;
    };

function parseBoolEnv(raw?: string | null): boolean | undefined {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes") return true;
  if (v === "false" || v === "0" || v === "no") return false;
  return undefined;
}

/**
 * Parses a password hash from environment variables.
 * Supports `b64:<base64>` (prevents `$` expansion in `.env` / Docker Compose)
 * as well as raw `$argon2*` or `$2*` (bcrypt) hash strings.
 */
export function parsePasswordHash(raw?: string | null): string | null {
  let trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("b64:")) {
    try {
      trimmed = Buffer.from(trimmed.slice(4).trim(), "base64").toString("utf8").trim();
    } catch {
      return null;
    }
  }
  if (trimmed.startsWith("$argon2") || trimmed.startsWith("$2")) {
    return trimmed;
  }
  return null;
}

/** Reads authentication configuration from environment variables (`CINEVAULT_AUTH_*`). */
export function resolveAuthConfigFromEnv(env: Record<string, string | undefined> = process.env): AuthOptions {
  const username = env.CINEVAULT_AUTH_USER?.trim() || undefined;
  const passwordHash = env.CINEVAULT_AUTH_PASSWORD_HASH?.trim() || undefined;
  const password = env.CINEVAULT_AUTH_PASSWORD || undefined;
  const secret = env.CINEVAULT_AUTH_SECRET?.trim() || undefined;
  const parsedDays = env.CINEVAULT_AUTH_SESSION_DAYS
    ? Number.parseInt(env.CINEVAULT_AUTH_SESSION_DAYS, 10)
    : undefined;
  const sessionDays =
    parsedDays !== undefined && Number.isFinite(parsedDays) ? parsedDays : undefined;
  const trustProxy = parseBoolEnv(env.CINEVAULT_TRUST_PROXY) ?? false;
  const explicitEnabled = parseBoolEnv(env.CINEVAULT_AUTH_ENABLED);

  const hasCreds = Boolean(username && (passwordHash || password));
  const enabled = explicitEnabled !== undefined ? explicitEnabled : hasCreds;

  return {
    enabled,
    username,
    passwordHash,
    password,
    secret,
    sessionDays,
    trustProxy,
  };
}

function sha256Bytes(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function constantTimeStringEq(a: string, b: string): boolean {
  return timingSafeEqual(sha256Bytes(a), sha256Bytes(b));
}

function parseCookieHeader(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, val);
  }
  return map;
}

/** Creates the authentication & token manager backed by a persistent secret store. */
export function createAuthManager(
  opts: AuthOptions,
  secretStore: { get(): string | null; set(val: string): void },
) {
  const enabled = Boolean(opts.enabled);
  const username = (opts.username ?? "").trim();
  const trustProxy = Boolean(opts.trustProxy);
  const rawDays = Number.isFinite(opts.sessionDays) ? Math.floor(opts.sessionDays!) : 30;
  const sessionDays = Math.max(1, Math.min(90, rawDays));
  const sessionMaxAgeSec = sessionDays * 86400;

  // Resolve or persist HMAC signing secret
  let secret = (opts.secret ?? "").trim();
  if (secret.length < 16) {
    const stored = (secretStore.get() ?? "").trim();
    if (stored.length >= 16) {
      secret = stored;
    } else {
      secret = randomBytes(32).toString("hex");
      secretStore.set(secret);
    }
  }

  // Resolve password hash (prefer pre-hashed value; fall back to hashing plaintext once at boot)
  let passwordHash = parsePasswordHash(opts.passwordHash);
  if (!passwordHash && opts.password && opts.password.length > 0) {
    passwordHash = Bun.password.hashSync(opts.password, {
      algorithm: "argon2id",
      memoryCost: 16384,
      timeCost: 2,
    });
  }

  // Dummy hash prevents timing side-channel user enumeration
  const dummyHash = Bun.password.hashSync(randomBytes(16).toString("hex"), {
    algorithm: "argon2id",
    memoryCost: 16384,
    timeCost: 2,
  });

  const configured = Boolean(username && passwordHash);

  // Per-IP sliding-window brute-force limiter
  const failedAttempts = new Map<string, number[]>();
  let lastCleanupAt = Date.now();

  function pruneStaleAttempts(now: number): void {
    if (now - lastCleanupAt < 60_000) return;
    lastCleanupAt = now;
    for (const [ip, timestamps] of failedAttempts.entries()) {
      const fresh = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) failedAttempts.delete(ip);
      else failedAttempts.set(ip, fresh);
    }
  }

  function getRateLimitRetrySec(ip: string, now = Date.now()): number {
    pruneStaleAttempts(now);
    const list = (failedAttempts.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    failedAttempts.set(ip, list);
    if (list.length < MAX_FAILED_ATTEMPTS) return 0;
    const oldest = list[0]!;
    return Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
  }

  function recordFailure(ip: string, now = Date.now()): void {
    const list = (failedAttempts.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    list.push(now);
    failedAttempts.set(ip, list);
  }

  function clearFailures(ip: string): void {
    failedAttempts.delete(ip);
  }

  function getClientIp(req: Request, directIp?: string | null): string {
    if (trustProxy) {
      const cfIp = req.headers.get("cf-connecting-ip")?.trim();
      if (cfIp) return cfIp;
      const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
      if (xff) return xff;
    }
    return directIp?.trim() || "unknown";
  }

  function isSecureRequest(req: Request, url: URL): boolean {
    if (url.protocol === "https:") return true;
    if (trustProxy) {
      const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
      if (proto === "https") return true;
    }
    return false;
  }

  function signToken(payload: TokenPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
    return `${encoded}.${sig}`;
  }

  function verifyToken(token: string | null | undefined): TokenPayload | null {
    if (!token) return null;
    const dot = token.indexOf(".");
    if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
    const encoded = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = createHmac("sha256", secret).update(encoded).digest("base64url");
    if (!constantTimeStringEq(sig, expected)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenPayload;
      if (!parsed || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function buildSessionCookie(user: string, secure: boolean): string {
    const token = signToken({
      scope: "session",
      sub: user,
      exp: Date.now() + sessionMaxAgeSec * 1000,
    });
    return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${sessionMaxAgeSec}${secure ? "; Secure" : ""}`;
  }

  function buildClearSessionCookie(secure: boolean): string {
    return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
  }

  function getSession(req: Request): { username: string } | null {
    if (!enabled) return null;
    const cookies = parseCookieHeader(req.headers.get("cookie"));
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    const payload = verifyToken(rawToken);
    if (!payload || payload.scope !== "session" || typeof payload.sub !== "string") {
      return null;
    }
    if (!configured || !constantTimeStringEq(payload.sub.toLowerCase(), username.toLowerCase())) {
      return null;
    }
    return { username: payload.sub };
  }

  function createMediaToken(ownerKind: OwnerKind, ownerId: number): { token: string | null; expiresAt: number | null } {
    if (!enabled) return { token: null, expiresAt: null };
    const expiresAt = Date.now() + MEDIA_TOKEN_TTL_MS;
    const token = signToken({ scope: "media", ownerKind, ownerId, exp: expiresAt });
    return { token, expiresAt };
  }

  function verifyMediaToken(token: string | null | undefined, ownerKind: OwnerKind, ownerId: number): boolean {
    if (!enabled) return true;
    const payload = verifyToken(token);
    if (!payload || payload.scope !== "media") return false;
    return payload.ownerKind === ownerKind && payload.ownerId === ownerId;
  }

  function getStatus(req: Request): AuthStatus {
    if (!enabled) {
      return { enabled: false, configured, authenticated: true, username: null };
    }
    const session = getSession(req);
    return {
      enabled: true,
      configured,
      authenticated: Boolean(session),
      username: session?.username ?? null,
    };
  }

  async function verifyLogin(inputUser: string, inputPassword: string, ip: string): Promise<LoginResult> {
    if (!configured || !passwordHash) {
      return {
        ok: false,
        code: "AUTH_NOT_CONFIGURED",
        status: 503,
        error: "Authentication is enabled but credentials are not configured on the server.",
      };
    }

    const retryAfterSec = getRateLimitRetrySec(ip);
    if (retryAfterSec > 0) {
      return {
        ok: false,
        code: "RATE_LIMITED",
        status: 429,
        error: "Too many failed login attempts. Please wait and try again.",
        retryAfterSec,
      };
    }

    const userMatch = constantTimeStringEq(
      (inputUser ?? "").trim().toLowerCase(),
      username.toLowerCase(),
    );
    const pwMatch = await Bun.password.verify(
      typeof inputPassword === "string" ? inputPassword : "",
      userMatch ? passwordHash : dummyHash,
    );

    if (!userMatch || !pwMatch) {
      recordFailure(ip);
      return {
        ok: false,
        code: "INVALID_CREDENTIALS",
        status: 401,
        error: "Invalid username or password.",
      };
    }

    clearFailures(ip);
    return { ok: true, username };
  }

  return {
    enabled,
    configured,
    getClientIp,
    isSecureRequest,
    buildSessionCookie,
    buildClearSessionCookie,
    getSession,
    getStatus,
    createMediaToken,
    verifyMediaToken,
    verifyLogin,
  };
}

export type AuthManager = ReturnType<typeof createAuthManager>;
