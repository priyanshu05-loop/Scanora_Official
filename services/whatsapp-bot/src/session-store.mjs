// Backs up the Baileys auth folder to Postgres (platform_settings table) so a
// redeploy on Render (ephemeral disk) does not require scanning the QR again.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { config } from "./config.mjs";

const pool = config.databaseUrl
  ? new pg.Pool({
      connectionString: config.databaseUrl,
      ssl: { rejectUnauthorized: false },
      max: 2,
      idleTimeoutMillis: 30_000,
    })
  : null;

export const persistenceEnabled = Boolean(pool);

export function ensureAuthDir() {
  fs.mkdirSync(config.authDir, { recursive: true });
}

export function localSessionFileCount() {
  return fs.existsSync(config.authDir) ? fs.readdirSync(config.authDir).length : 0;
}

export async function restoreSession() {
  if (!pool) return 0;
  try {
    const { rows } = await pool.query("SELECT value FROM platform_settings WHERE key = $1 LIMIT 1", [config.sessionKey]);
    const files = rows[0]?.value;
    if (!files || typeof files !== "object") return 0;
    ensureAuthDir();
    let count = 0;
    for (const [name, content] of Object.entries(files)) {
      if (name.includes("/") || name.includes("..")) continue;
      fs.writeFileSync(path.join(config.authDir, name), String(content), "utf8");
      count++;
    }
    console.log(`[Session] Restored ${count} files from database.`);
    return count;
  } catch (err) {
    console.warn("[Session] Restore failed:", err.message);
    return 0;
  }
}

let backupTimer = null;
export function scheduleBackup() {
  if (!pool) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(async () => {
    try {
      if (!fs.existsSync(config.authDir)) return;
      const names = fs.readdirSync(config.authDir);
      if (names.length === 0) return;
      const data = {};
      for (const n of names) data[n] = fs.readFileSync(path.join(config.authDir, n), "utf8");
      await pool.query(
        `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [config.sessionKey, JSON.stringify(data)]
      );
      console.log(`[Session] Backed up ${names.length} files.`);
    } catch (err) {
      console.warn("[Session] Backup failed:", err.message);
    }
  }, 3000);
}

export async function clearSession() {
  clearTimeout(backupTimer);
  fs.rmSync(config.authDir, { recursive: true, force: true });
  if (!pool) return;
  try {
    await pool.query("DELETE FROM platform_settings WHERE key = $1", [config.sessionKey]);
  } catch (err) {
    console.warn("[Session] Could not delete DB backup:", err.message);
  }
}
