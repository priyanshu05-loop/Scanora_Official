import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const here = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  port: Number(process.env.PORT) || 8000,
  apiSecret: process.env.API_SECRET || "",
  databaseUrl: process.env.DATABASE_URL || "",
  siteUrl: (process.env.SITE_URL || "https://scanora-official.vercel.app").replace(/\/$/, ""),
  selfUrl: (process.env.RENDER_EXTERNAL_URL || process.env.SELF_URL || "").replace(/\/$/, ""),
  authDir: path.resolve(here, "..", "auth_info"),
  sessionKey: "scanora_whatsapp_session",
  autoReply: process.env.AUTO_REPLY !== "false",
  autoReplyCooldownMs: 6 * 60 * 60 * 1000,
  defaultCountryCode: process.env.DEFAULT_COUNTRY_CODE || "91",
};

if (!config.apiSecret || config.apiSecret.length < 16) {
  console.error("[Config] API_SECRET is missing or shorter than 16 characters. Refusing to start.");
  process.exit(1);
}
