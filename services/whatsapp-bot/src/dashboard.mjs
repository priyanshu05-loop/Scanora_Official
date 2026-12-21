// Admin dashboard: password login (API_SECRET) -> signed httpOnly cookie.
import crypto from "node:crypto";
import { config } from "./config.mjs";
import { maskPhone, state } from "./whatsapp.mjs";

const COOKIE = "scanora_bot_admin";
const SESSION_MS = 12 * 60 * 60 * 1000;

function sign(value) {
  return crypto.createHmac("sha256", config.apiSecret).update(value).digest("hex");
}

export function safeEqual(a, b) {
  const ab = Buffer.from(String(a ?? ""));
  const bb = Buffer.from(String(b ?? ""));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export function makeSessionCookie(secure) {
  const exp = String(Date.now() + SESSION_MS);
  const token = `${exp}.${sign(`admin:${exp}`)}`;
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=${SESSION_MS / 1000}${secure ? "; Secure" : ""}`;
}

export const clearSessionCookie = `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=0`;

export function isAdmin(req) {
  const raw = (req.headers.cookie || "").split(";").map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const [exp, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, sign(`admin:${exp}`));
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function page(body, { refresh } = {}) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ""}
<title>Scanora WhatsApp Bot</title>
<style>
  *{box-sizing:border-box} body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1f17;color:#e8f3ec;font:15px/1.5 system-ui,sans-serif}
  .card{background:#163024;border:1px solid #24503b;border-radius:18px;padding:28px;width:min(420px,92vw);text-align:center}
  h1{font-size:20px;margin:0 0 4px} .sub{color:#8fb9a2;font-size:13px;margin:0 0 20px}
  .pill{display:inline-block;padding:4px 12px;border-radius:999px;font-weight:600;font-size:13px}
  .ok{background:#1f6f45;color:#dfffea} .warn{background:#7a5a12;color:#fff4d6} .bad{background:#7a1f1f;color:#ffe1e1}
  img{background:#fff;border-radius:12px;padding:8px;margin:18px 0;width:260px;max-width:100%}
  table{width:100%;margin:18px 0;border-collapse:collapse;text-align:left} td{padding:6px 4px;border-bottom:1px solid #24503b} td:last-child{text-align:right;font-weight:600}
  input,button{width:100%;padding:11px;border-radius:10px;border:1px solid #2e6a4d;font:inherit}
  input{background:#0f1f17;color:#e8f3ec;margin-bottom:10px} button{background:#2e7d52;color:#fff;border:0;font-weight:600;cursor:pointer}
  button.secondary{background:transparent;border:1px solid #2e6a4d;color:#8fb9a2;margin-top:8px} .err{color:#ff9d9d;font-size:13px}
  form{margin:0}
</style></head><body><div class="card">${body}</div></body></html>`;
}

export function loginPage(error) {
  return page(`<h1>Scanora WhatsApp Bot</h1><p class="sub">Admin sign-in</p>
<form method="post" action="/admin/login">
  <input type="password" name="password" placeholder="API secret" autocomplete="current-password" required autofocus>
  ${error ? `<p class="err">${esc(error)}</p>` : ""}
  <button type="submit">Sign in</button>
</form>`);
}

function uptime(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

export function dashboardPage() {
  const c = state.connection;
  const badge =
    c === "open" ? `<span class="pill ok">Connected</span>` :
    c === "qr" ? `<span class="pill warn">Waiting for QR scan</span>` :
    `<span class="pill bad">${esc(c === "closed" ? "Reconnecting" : "Starting")}</span>`;

  const qr = c === "qr" && state.qrDataUrl
    ? `<img src="${state.qrDataUrl}" alt="WhatsApp QR code"><p class="sub">WhatsApp → Settings → Linked devices → Link a device</p>`
    : "";

  const stats = `<table>
<tr><td>Linked number</td><td>${state.phone ? "+" + esc(maskPhone(state.phone)) : "-"}</td></tr>
<tr><td>Service uptime</td><td>${uptime(Date.now() - state.startedAt)}</td></tr>
<tr><td>OTPs sent</td><td>${state.sent.otp}</td></tr>
<tr><td>Order messages</td><td>${state.sent.order}</td></tr>
<tr><td>Auto-replies</td><td>${state.sent.autoReply}</td></tr>
<tr><td>Failed sends</td><td>${state.sent.failed}</td></tr>
</table>`;

  return page(`<h1>Scanora WhatsApp Bot</h1><p class="sub">Admin dashboard</p>${badge}${qr}${stats}
<form method="post" action="/admin/relink" onsubmit="return confirm('Unlink the current WhatsApp number and show a new QR code?')"><button type="submit">Unlink &amp; relink number</button></form>
<form method="post" action="/admin/logout"><button class="secondary" type="submit">Sign out</button></form>`,
  { refresh: c === "open" ? 30 : 5 });
}
