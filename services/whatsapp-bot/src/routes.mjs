import express from "express";
import { config } from "./config.mjs";
import {
  clearSessionCookie,
  dashboardPage,
  isAdmin,
  loginPage,
  makeSessionCookie,
  safeEqual,
} from "./dashboard.mjs";
import { newOrderForRestaurant, orderUpdateForDiner, otpMessage } from "./messages.mjs";
import { isConnected, maskPhone, relink, sendText, state } from "./whatsapp.mjs";

/** Simple fixed-window rate limiter keyed by IP. */
function rateLimit(max, windowMs) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (req, res, next) => {
    const key = req.ip || "unknown";
    const n = (hits.get(key) || 0) + 1;
    hits.set(key, n);
    if (n > max) return res.status(429).json({ success: false, error: "Too many requests. Please wait." });
    next();
  };
}

function requireApiKey(req, res, next) {
  if (!safeEqual(req.get("x-api-key"), config.apiSecret)) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.redirect(303, "/admin");
  next();
}

async function deliver(res, kind, phone, text) {
  try {
    const { messageId, number } = await sendText(phone, text);
    state.sent[kind]++;
    console.log(`[Send] ${kind} -> +${maskPhone(number)}`);
    return res.json({ success: true, messageId, phone: number, timestamp: new Date().toISOString() });
  } catch (err) {
    state.sent.failed++;
    console.warn(`[Send] ${kind} failed:`, err.message);
    return res.status(err.status || 500).json({ success: false, error: err.message });
  }
}

const ORDER_EVENTS = new Set(["NEW_ORDER", "STATUS_UPDATE"]);
const ORDER_STATUSES = new Set(["PENDING", "PREPARING", "SERVED", "COMPLETED", "CANCELLED"]);

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  app.use("/admin", express.urlencoded({ extended: false, limit: "4kb" }));
  app.use((req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    next();
  });

  // Public
  app.get("/ping", (_req, res) => res.type("text").send("pong"));
  app.get("/", (_req, res) =>
    res.json({ service: "Scanora WhatsApp Gateway", status: "online", connected: isConnected(), timestamp: new Date().toISOString() })
  );

  // Server-to-server API (x-api-key)
  app.get("/status", requireApiKey, (_req, res) =>
    res.json({
      connected: isConnected(),
      connection: state.connection,
      phone: state.phone ? `+${maskPhone(state.phone)}` : null,
      uptimeSeconds: Math.floor((Date.now() - state.startedAt) / 1000),
      sent: state.sent,
    })
  );

  app.post("/send-otp", rateLimit(30, 60_000), requireApiKey, (req, res) => {
    const { phone, otp, type = "SIGNUP" } = req.body || {};
    if (!phone || !/^\d{4,8}$/.test(String(otp || ""))) {
      return res.status(400).json({ success: false, error: "phone and a 4-8 digit otp are required" });
    }
    return deliver(res, "otp", phone, otpMessage(String(otp), String(type)));
  });

  app.post("/notify-order", rateLimit(120, 60_000), requireApiKey, (req, res) => {
    const b = req.body || {};
    const recipient = b.recipient === "RESTAURANT" ? "RESTAURANT" : "DINER";
    if (!b.phone || !b.orderNumber || !ORDER_EVENTS.has(b.event)) {
      return res.status(400).json({ success: false, error: "phone, orderNumber and event (NEW_ORDER|STATUS_UPDATE) are required" });
    }
    const order = {
      event: b.event,
      orderNumber: String(b.orderNumber).slice(0, 30),
      restaurantName: String(b.restaurantName || "").slice(0, 80),
      tableNumber: String(b.tableNumber || "").slice(0, 30),
      customerName: b.customerName ? String(b.customerName).slice(0, 80) : "",
      status: ORDER_STATUSES.has(b.status) ? b.status : "PENDING",
      total: Number(b.total) || 0,
      notes: b.notes ? String(b.notes).slice(0, 200) : "",
      cancelReason: b.cancelReason ? String(b.cancelReason).slice(0, 200) : "",
      items: Array.isArray(b.items) ? b.items.slice(0, 30) : [],
    };
    const text = recipient === "RESTAURANT" ? newOrderForRestaurant(order) : orderUpdateForDiner(order);
    return deliver(res, "order", b.phone, text);
  });

  // Admin dashboard (cookie session)
  app.get("/admin", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.type("html").send(isAdmin(req) ? dashboardPage() : loginPage());
  });

  app.post("/admin/login", rateLimit(5, 15 * 60_000), (req, res) => {
    if (!safeEqual(req.body?.password, config.apiSecret)) {
      return res.status(401).type("html").send(loginPage("Wrong secret."));
    }
    res.set("Set-Cookie", makeSessionCookie(req.secure)).redirect(303, "/admin");
  });

  app.post("/admin/logout", (_req, res) => res.set("Set-Cookie", clearSessionCookie).redirect(303, "/admin"));

  app.post("/admin/relink", requireAdmin, async (_req, res) => {
    await relink();
    res.redirect(303, "/admin");
  });

  app.use((_req, res) => res.status(404).json({ success: false, error: "Not found" }));
  return app;
}
