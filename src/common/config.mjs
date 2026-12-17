// Demo configuration (config/demo.json, committed) and local secrets (.data/secrets.json, git-ignored).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DATA = process.env.FAA_DATA ?? join(ROOT, ".data");

export function loadDemoConfig(path = process.env.FAA_CONFIG ?? join(ROOT, "config", "demo.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Shared tokens between the market and each provider adapter. Generated on first use. */
export function secrets() {
  const file = join(DATA, "secrets.json");
  let s = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  let changed = false;
  s.providerTokens ??= {};
  for (const p of loadDemoConfig().providers) {
    if (!s.providerTokens[p.id]) {
      s.providerTokens[p.id] = randomBytes(24).toString("base64url");
      changed = true;
    }
  }
  if (!s.adminToken) {
    s.adminToken = randomBytes(24).toString("base64url");
    changed = true;
  }
  if (changed) {
    mkdirSync(DATA, { recursive: true });
    writeFileSync(file, JSON.stringify(s, null, 2), { mode: 0o600 });
  }
  return s;
}
