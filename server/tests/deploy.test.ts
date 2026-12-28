import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createDb } from "../src/db";
import { createServer } from "../src/index";

const ROOT_DIR = join(import.meta.dir, "..", "..");

const LINUX_FILES = [
  "deploy/Caddyfile.template",
  "deploy/cinevault.service.template",
  "deploy/rclone-gdrive.service.template",
  "deploy/setup-oracle-ubuntu.sh",
  "deploy/update.sh",
];

describe("Oracle Cloud deployment kit", () => {
  test("includes all deployment templates, helper scripts, and documentation", () => {
    for (const rel of [
      ...LINUX_FILES,
      "scripts/rclone-auth-windows.ps1",
      "docs/DEPLOY_ORACLE_CLOUD.md",
      ".env.example",
    ]) {
      expect(existsSync(join(ROOT_DIR, rel))).toBe(true);
    }
  });

  test("keeps strict LF line endings in all Linux shell scripts and systemd/Caddy templates", () => {
    for (const rel of LINUX_FILES) {
      const content = readFileSync(join(ROOT_DIR, rel), "utf8");
      expect(content).not.toContain("\r");
    }
  });

  test("Caddyfile disables proxy buffering and timeouts for smooth video streaming", () => {
    const caddy = readFileSync(join(ROOT_DIR, "deploy/Caddyfile.template"), "utf8");
    expect(caddy).toContain("flush_interval -1");
    expect(caddy).toContain("read_timeout 0");
    expect(caddy).toContain("write_timeout 0");
    expect(caddy).toContain("127.0.0.1:__PORT__");
  });

  test("setup-oracle-ubuntu.sh enforces loopback bind, Argon2id auth, trust proxy, chmod 600, and root_folder_id", () => {
    const sh = readFileSync(join(ROOT_DIR, "deploy/setup-oracle-ubuntu.sh"), "utf8");
    expect(sh).toContain("set -euo pipefail");
    expect(sh).toContain("CINEVAULT_HOST=127.0.0.1");
    expect(sh).toContain("CINEVAULT_AUTH_ENABLED=true");
    expect(sh).toContain("CINEVAULT_TRUST_PROXY=true");
    expect(sh).toContain("chmod 600");
    expect(sh).toContain("auth:hash");
    expect(sh).toContain("root_folder_id");
    expect(sh).toContain("netfilter-persistent save");
  });

  test("createServer respects CINEVAULT_HOST when opts.hostname is omitted", () => {
    const prev = process.env.CINEVAULT_HOST;
    process.env.CINEVAULT_HOST = "127.0.0.1";
    const db = createDb(":memory:");
    const srv = createServer({ db, port: 0, autoScan: false, auth: { enabled: false } });
    try {
      expect(srv.server.hostname).toBe("127.0.0.1");
    } finally {
      srv.stop(true);
      db.close();
      if (prev === undefined) delete process.env.CINEVAULT_HOST;
      else process.env.CINEVAULT_HOST = prev;
    }
  });
});
