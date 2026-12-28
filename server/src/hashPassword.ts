/**
 * @module server/src/hashPassword
 * CLI utility to generate Argon2id password hashes for `.env` or Docker Compose.
 * Usage:
 *   bun run auth:hash -- "your-strong-password"
 *   echo "your-strong-password" | bun run auth:hash
 */

async function readPassword(): Promise<string> {
  const arg = process.argv.slice(2).filter((a) => a !== "--").join(" ").trim();
  if (arg) return arg;

  if (!process.stdin.isTTY) {
    return (await new Response(Bun.stdin.stream()).text()).trim();
  }

  process.stdout.write("Enter password to hash for CineVault: ");
  const line = (await new Promise<string>((resolve) => {
    let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk: string) => {
      buf += chunk;
      if (buf.includes("\n") || buf.includes("\r")) {
        process.stdin.pause();
        resolve(buf);
      }
    });
  })).trim();
  return line;
}

const password = await readPassword();
if (!password) {
  console.error("Error: password cannot be empty.");
  process.exit(1);
}

const hash = await Bun.password.hash(password, {
  algorithm: "argon2id",
  memoryCost: 16384,
  timeCost: 2,
});
const b64 = `b64:${Buffer.from(hash, "utf8").toString("base64")}`;

console.log("\nAdd ONE of the following lines to your .env file:\n");
console.log(`# Option A: Single-quoted raw Argon2id hash (Bun / shell .env)`);
console.log(`CINEVAULT_AUTH_PASSWORD_HASH='${hash}'\n`);
console.log(`# Option B: Base64-wrapped (safe for Docker Compose & systemd without $ escaping)`);
console.log(`CINEVAULT_AUTH_PASSWORD_HASH=${b64}\n`);

export {};
