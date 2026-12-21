// Scanora-branded WhatsApp message templates.
import { config } from "./config.mjs";

const LINE = "────────────────────";
const FOOTER = `${LINE}\n_Scanora · Digital QR Menus_\n${config.siteUrl}`;

const OTP_TITLES = {
  SIGNUP: ["Account Verification", "Your verification code is:"],
  LOGIN: ["Sign-In Verification", "Your sign-in code is:"],
  PASSWORD_RESET: ["Password Reset", "Your password reset code is:"],
};

export function otpMessage(otp, type = "SIGNUP") {
  const [title, intro] = OTP_TITLES[type] || OTP_TITLES.SIGNUP;
  return `🔐 *Scanora · ${title}*
${LINE}

${intro}

*${otp}*

Copy: \`${otp}\`

⏱️ Valid for 10 minutes.
🔒 Never share this code. Scanora staff will never ask for it.

${FOOTER}`;
}

const STATUS_TEXT = {
  PENDING: ["🕒", "Order received", "The restaurant has your order and will confirm it shortly."],
  PREPARING: ["👨‍🍳", "Being prepared", "The kitchen has started preparing your order."],
  SERVED: ["🍽️", "Served", "Your order is on the table. Enjoy your meal!"],
  COMPLETED: ["✅", "Completed", "Thank you for dining with us!"],
  CANCELLED: ["❌", "Cancelled", "Your order was cancelled. Please speak to the staff if this is unexpected."],
};

const rupees = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function itemLines(items = []) {
  return items
    .slice(0, 15)
    .map((it) => `• ${it.quantity || 1} × ${String(it.name || "Item").slice(0, 60)}`)
    .join("\n");
}

/** Message to the restaurant owner when a new order arrives. */
export function newOrderForRestaurant(o) {
  return `🛎️ *New order ${o.orderNumber}*
${LINE}
🏠 ${o.restaurantName || "Your restaurant"}
🪑 Table: *${o.tableNumber || "-"}*
${o.customerName ? `👤 ${o.customerName}\n` : ""}
${itemLines(o.items)}

💰 Total: *${rupees(o.total)}*
${o.notes ? `📝 ${o.notes}\n` : ""}
Open your Scanora dashboard to accept it.

${FOOTER}`;
}

/** Message to the diner when their order is placed or its status changes. */
export function orderUpdateForDiner(o) {
  const [icon, label, text] = STATUS_TEXT[o.status] || STATUS_TEXT.PENDING;
  const showItems = o.event === "NEW_ORDER";
  return `${icon} *${o.restaurantName || "Your order"}: ${label}*
${LINE}
Order *${o.orderNumber}* · Table ${o.tableNumber || "-"}
${showItems ? `\n${itemLines(o.items)}\n\n💰 Total: *${rupees(o.total)}*\n` : ""}
${text}
${o.status === "CANCELLED" && o.cancelReason ? `Reason: ${o.cancelReason}\n` : ""}
${FOOTER}`;
}

export function welcomeMessage() {
  return `👋 *Hi from Scanora!*
${LINE}
This number sends Scanora verification codes and order updates. Replies here aren't monitored.

📱 Restaurants: create your free digital QR menu at
${config.siteUrl}

❓ Need help? Visit ${config.siteUrl}/contact

${FOOTER}`;
}
