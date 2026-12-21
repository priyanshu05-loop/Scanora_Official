// Replies to people who message the bot number with a short welcome/help text.
import { isJidBroadcast, isJidGroup, isJidNewsletter, isJidStatusBroadcast } from "baileys";
import { config } from "./config.mjs";
import { welcomeMessage } from "./messages.mjs";
import { state } from "./whatsapp.mjs";

const KEYWORDS = /^\s*(hi+|hello+|hey+|hii+|menu|help|start|scanora|namaste)\b/i;
const lastReplyAt = new Map(); // jid -> timestamp

// Forget old entries hourly so the map does not grow forever.
setInterval(() => {
  const cutoff = Date.now() - config.autoReplyCooldownMs;
  for (const [jid, ts] of lastReplyAt) if (ts < cutoff) lastReplyAt.delete(jid);
}, 60 * 60 * 1000).unref();

function textOf(msg) {
  const m = msg.message || {};
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || "";
}

export async function handleIncoming(sock, msg) {
  if (!config.autoReply) return;
  const jid = msg.key?.remoteJid;
  if (!jid || msg.key.fromMe) return;
  if (isJidGroup(jid) || isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid)) return;

  const text = textOf(msg);
  if (!KEYWORDS.test(text)) return;

  const last = lastReplyAt.get(jid) || 0;
  if (Date.now() - last < config.autoReplyCooldownMs) return;
  lastReplyAt.set(jid, Date.now());

  await sock.sendMessage(jid, { text: welcomeMessage() }, { quoted: msg });
  state.sent.autoReply++;
}
