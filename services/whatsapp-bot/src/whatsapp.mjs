// WhatsApp socket lifecycle: connect, QR, reconnect, logout, send.
import pino from "pino";
import QRCode from "qrcode";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from "baileys";
import { config } from "./config.mjs";
import {
  clearSession,
  ensureAuthDir,
  localSessionFileCount,
  restoreSession,
  scheduleBackup,
} from "./session-store.mjs";

const logger = pino({ level: process.env.BAILEYS_LOG_LEVEL || "silent" });

export const state = {
  connection: "starting", // starting | qr | open | closed
  qrDataUrl: null,
  phone: null,
  startedAt: Date.now(),
  connectedAt: null,
  sent: { otp: 0, order: 0, autoReply: 0, failed: 0 },
};

let sock = null;
let starting = false;
let reconnectTimer = null;
const messageHandlers = [];

/** Register a handler for incoming messages: (sock, msg) => void */
export function onIncomingMessage(handler) {
  messageHandlers.push(handler);
}

export async function start() {
  if (starting) return;
  starting = true;
  clearTimeout(reconnectTimer);
  try {
    ensureAuthDir();
    if (localSessionFileCount() < 2) await restoreSession();

    const { state: authState, saveCreds } = await useMultiFileAuthState(config.authDir);
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

    sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: authState,
      logger,
      browser: Browsers.ubuntu("Scanora"),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
    });

    sock.ev.on("creds.update", async () => {
      await saveCreds();
      scheduleBackup();
    });

    sock.ev.on("connection.update", (u) => handleConnectionUpdate(u));

    sock.ev.on("messages.upsert", ({ messages, type }) => {
      if (type !== "notify") return;
      for (const msg of messages) {
        for (const h of messageHandlers) {
          Promise.resolve(h(sock, msg)).catch((err) => console.warn("[Incoming] handler error:", err.message));
        }
      }
    });
  } catch (err) {
    console.error("[WhatsApp] Start failed:", err.message);
    scheduleReconnect(10_000);
  } finally {
    starting = false;
  }
}

async function handleConnectionUpdate({ connection, lastDisconnect, qr }) {
  if (qr) {
    state.connection = "qr";
    state.phone = null;
    state.qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 }).catch(() => null);
    console.log("[WhatsApp] New QR code ready. Open /admin to scan it.");
  }

  if (connection === "open") {
    state.connection = "open";
    state.qrDataUrl = null;
    state.connectedAt = Date.now();
    state.phone = sock?.user?.id ? sock.user.id.split(":")[0].split("@")[0] : null;
    console.log(`[WhatsApp] Connected as +${maskPhone(state.phone)}`);
    scheduleBackup();
  }

  if (connection === "close") {
    state.connection = "closed";
    state.connectedAt = null;
    const code = lastDisconnect?.error?.output?.statusCode;
    if (code === DisconnectReason.loggedOut) {
      console.log("[WhatsApp] Logged out from phone. Clearing session; a new QR will be shown.");
      await clearSession();
      scheduleReconnect(2000);
    } else {
      console.log(`[WhatsApp] Connection closed (code ${code ?? "?"}). Reconnecting...`);
      scheduleReconnect(code === DisconnectReason.restartRequired ? 500 : 5000);
    }
  }
}

function scheduleReconnect(ms) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(start, ms);
}

/** Unlink the current phone and start fresh (new QR). */
export async function relink() {
  try {
    await sock?.logout();
  } catch {
    // socket may already be closed
  }
  try {
    sock?.end(undefined);
  } catch {
    // ignore
  }
  await clearSession();
  state.connection = "starting";
  state.phone = null;
  scheduleReconnect(1000);
}

export function isConnected() {
  return state.connection === "open" && Boolean(sock);
}

export function maskPhone(phone) {
  if (!phone) return "";
  const s = String(phone);
  return s.length <= 6 ? "****" : `${s.slice(0, 4)}****${s.slice(-2)}`;
}

/** Normalise a phone number to WhatsApp digits (defaults to the configured country code). */
export function toWhatsAppNumber(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `${config.defaultCountryCode}${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

/** Send a text message to a phone number. Throws on failure. */
export async function sendText(phone, text) {
  if (!isConnected()) throw Object.assign(new Error("WhatsApp is not connected"), { status: 503 });
  const number = toWhatsAppNumber(phone);
  if (!number) throw Object.assign(new Error("Invalid phone number"), { status: 400 });
  const result = await sock.sendMessage(`${number}@s.whatsapp.net`, { text });
  return { messageId: result?.key?.id, number };
}
