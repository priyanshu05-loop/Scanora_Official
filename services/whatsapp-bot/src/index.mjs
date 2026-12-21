import { config } from "./config.mjs";
import { handleIncoming } from "./autoreply.mjs";
import { createApp } from "./routes.mjs";
import { persistenceEnabled } from "./session-store.mjs";
import { onIncomingMessage, start } from "./whatsapp.mjs";

onIncomingMessage(handleIncoming);
start();

createApp().listen(config.port, "0.0.0.0", () => {
  console.log(`[Scanora Bot] Listening on port ${config.port}`);
  console.log(`[Scanora Bot] Admin dashboard: ${config.selfUrl || `http://localhost:${config.port}`}/admin`);
  console.log(`[Scanora Bot] Session backup to database: ${persistenceEnabled ? "on" : "off (set DATABASE_URL)"}`);
});

// Keep Render's free instance awake (it sleeps after 15 min without traffic).
if (config.selfUrl) {
  setInterval(() => {
    fetch(`${config.selfUrl}/ping`).catch((err) => console.warn("[Keep-alive] ping failed:", err.message));
  }, 10 * 60 * 1000);
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    console.log(`[Scanora Bot] ${sig} received, shutting down.`);
    process.exit(0);
  });
}
process.on("unhandledRejection", (err) => console.error("[Scanora Bot] Unhandled rejection:", err));
