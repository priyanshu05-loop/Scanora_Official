# Scanora WhatsApp Bot: Deploy on Render

A small Node service that links one WhatsApp number (by QR code) and sends:

- **OTP codes** for signup, login and password reset (`POST /send-otp`)
- **Order messages**: new order to the restaurant, and order placed / status changes to the diner (`POST /notify-order`)
- **Auto-replies** to people who message the number with "hi", "menu" or "help" (once per person every 6 hours)

It also has a password-protected **admin dashboard** at `/admin` for scanning the QR code and checking status.

> It uses Baileys (WhatsApp Web protocol), which WhatsApp does not officially support. Use a dedicated number, not your personal one, and avoid bulk messaging.

---

## 1. Generate a secret

```bash
openssl rand -hex 32
```

Use this value as `API_SECRET` on Render **and** as `WHATSAPP_BOT_SECRET` in the web app. It is also the dashboard password.

## 2. Create the service on Render

Option A, Blueprint: In Render choose **New → Blueprint**, pick this repo and set **Blueprint Path** to `services/whatsapp-bot/render.yaml`. Render asks for the `API_SECRET` and `DATABASE_URL` values.

Option B, manual: **New → Web Service**, pick this repo, then:

| Setting | Value |
|---|---|
| Name | `scanora-whatsapp-bot` |
| Region | Singapore |
| Root Directory | `services/whatsapp-bot` |
| Runtime | Node |
| Build Command | `npm install --omit=dev` |
| Start Command | `npm start` |
| Instance Type | Free |

## 3. Environment variables (Render)

| Key | Value |
|---|---|
| `API_SECRET` | the secret from step 1 |
| `DATABASE_URL` | your Supabase connection string (same as the web app's `DIRECT_URL`) |
| `SITE_URL` | `https://scanora-official.vercel.app` |
| `NODE_VERSION` | `22` |

`DATABASE_URL` lets the bot back up its WhatsApp login to the `platform_settings` table (key `scanora_whatsapp_session`), so redeploys don't need a new QR scan. Render sets `RENDER_EXTERNAL_URL` itself, which turns on a 10-minute keep-alive ping.

## 4. Link the WhatsApp number

1. Open `https://scanora-whatsapp-bot.onrender.com/admin` (use your real Render URL).
2. Sign in with the `API_SECRET`.
3. On the phone: **WhatsApp → Settings → Linked devices → Link a device**, then scan the QR.
4. The dashboard shows **Connected**.

To switch numbers, use **Unlink & relink number** on the dashboard.

## 5. Connect the web app (Vercel + local `.env`)

```ini
WHATSAPP_BOT_URL="https://scanora-whatsapp-bot.onrender.com"
WHATSAPP_BOT_SECRET="<same value as API_SECRET>"
```

Redeploy on Vercel after changing these.

---

## Run locally

```bash
cd services/whatsapp-bot
cp .env.example .env      # fill in API_SECRET (and DATABASE_URL if you want backup)
npm install
npm start                 # http://localhost:8000/admin
```

Test (replace the secret and number):

```bash
curl -X POST http://localhost:8000/send-otp \
  -H "Content-Type: application/json" -H "x-api-key: $API_SECRET" \
  -d '{"phone":"9XXXXXXXXX","otp":"123456","type":"SIGNUP"}'

curl -X POST http://localhost:8000/notify-order \
  -H "Content-Type: application/json" -H "x-api-key: $API_SECRET" \
  -d '{"phone":"9XXXXXXXXX","recipient":"DINER","event":"NEW_ORDER","orderNumber":"#SC-1234","restaurantName":"Demo Cafe","tableNumber":"5","status":"PENDING","total":420,"items":[{"name":"Masala Dosa","quantity":2}]}'
```

## API reference

All `POST` endpoints and `/status` need the header `x-api-key: <API_SECRET>`.

| Method | Path | Body / notes |
|---|---|---|
| GET | `/ping` | Returns `pong` (health check) |
| GET | `/` | Public `{ status, connected }` |
| GET | `/status` | Connection, masked number, uptime, send counters |
| POST | `/send-otp` | `{ phone, otp, type: SIGNUP \| LOGIN \| PASSWORD_RESET }` |
| POST | `/notify-order` | `{ phone, recipient: RESTAURANT \| DINER, event: NEW_ORDER \| STATUS_UPDATE, orderNumber, restaurantName, tableNumber, status, total, items[], customerName?, notes?, cancelReason? }` |
| GET | `/admin` | Dashboard (login with `API_SECRET`) |
