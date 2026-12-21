/**
 * Scanora WhatsApp client
 * Talks to the Scanora WhatsApp bot (services/whatsapp-bot) to send OTPs and order notifications.
 * Includes safety guards so automated tests and sandboxed environments never message real numbers.
 */

export interface SendWhatsAppOtpResult {
  success: boolean;
  messageId?: string | undefined;
  phone?: string | undefined;
  error?: string | undefined;
}

export type WhatsAppOtpType = "SIGNUP" | "PASSWORD_RESET" | "LOGIN";

/**
 * Whitelist of phone numbers authorized to receive real WhatsApp messages during testing.
 * Owner's dedicated testing WhatsApp number: 9179878521 (+91 9179878521).
 */
export const PRIMARY_TEST_WHATSAPP_PHONE = "9179878521";

/**
 * Checks whether a phone number is in the authorized test whitelist
 */
export function isAuthorizedTestPhone(phone: string): boolean {
  if (!phone || typeof phone !== "string") return false;
  const last10 = phone.replace(/\D/g, "").slice(-10);

  if (last10 === PRIMARY_TEST_WHATSAPP_PHONE) return true;

  // Additional test numbers from environment variable (comma-separated)
  const envTestPhones = process.env["TEST_WHATSAPP_PHONE"];
  if (envTestPhones) {
    const list = envTestPhones.split(",").map((p) => p.replace(/\D/g, "").slice(-10));
    if (list.includes(last10)) return true;
  }

  return false;
}

function formatIndianPhone(phone: string): string | null {
  const ten = phone.replace(/\D/g, "").slice(-10);
  return ten.length === 10 ? `+91${ten}` : null;
}

/**
 * Returns a simulated result when real dispatch must not happen
 * (automated tests, or WHATSAPP_RESTRICT_TO_TEST=true for non-whitelisted numbers).
 */
function simulatedDispatch(formattedPhone: string, logLines: string[]): SendWhatsAppOtpResult | null {
  // 1. Automated test suites (Vitest / CI) never send real messages
  const isAutomatedTest = Boolean(process.env["VITEST"] || process.env["NODE_ENV"] === "test");
  if (isAutomatedTest && process.env["SEND_REAL_WHATSAPP_IN_TESTS"] !== "true") {
    return { success: true, messageId: `vitest-simulated-${Date.now()}`, phone: formattedPhone };
  }

  // 2. Optional sandbox: only whitelisted numbers receive real messages
  if (process.env["WHATSAPP_RESTRICT_TO_TEST"] === "true" && !isAuthorizedTestPhone(formattedPhone)) {
    console.log("================================================================");
    console.log("📱 [SCANORA WHATSAPP — SAFETY GUARD ACTIVE]");
    console.log(`Recipient:   ${formattedPhone} (SIMULATED — not in test whitelist)`);
    for (const line of logLines) console.log(line);
    console.log(`ℹ️ Real WhatsApp dispatch is restricted to: +91 ${PRIMARY_TEST_WHATSAPP_PHONE}`);
    console.log("================================================================");
    return { success: true, messageId: `sandbox-simulated-${Date.now()}`, phone: formattedPhone };
  }

  return null;
}

/** POST a JSON body to the WhatsApp bot. Never throws. */
async function postToBot(path: string, body: Record<string, unknown>): Promise<SendWhatsAppOtpResult> {
  const botUrl = (process.env["WHATSAPP_BOT_URL"] || "https://scanora-whatsapp-bot.onrender.com").replace(/\/$/, "");
  const apiKey = process.env["WHATSAPP_BOT_SECRET"];
  if (!apiKey) {
    return { success: false, error: "WHATSAPP_BOT_SECRET is not configured" };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(`${botUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

    if (!res.ok || !data["success"]) {
      return { success: false, error: String(data["error"] || `WhatsApp bot returned HTTP ${res.status}`) };
    }
    return {
      success: true,
      ...(typeof data["messageId"] === "string" ? { messageId: data["messageId"] } : {}),
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn(`[WhatsApp] Failed to reach bot at ${botUrl}${path}:`, errorMsg);
    return { success: false, error: errorMsg };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function sendWhatsAppOtp(
  phone: string,
  otp: string,
  type: WhatsAppOtpType = "SIGNUP"
): Promise<SendWhatsAppOtpResult> {
  if (!phone || typeof phone !== "string") {
    return { success: false, error: "Invalid phone number provided" };
  }
  const formattedPhone = `+91${phone.replace(/\D/g, "").slice(-10)}`;

  const simulated = simulatedDispatch(formattedPhone, [`Type:        ${type}`, `🔑 OTP:      >>> ${otp} <<<`]);
  if (simulated) return simulated;

  console.log(`[WhatsApp] Sending OTP to ${formattedPhone} (Type: ${type})`);
  const result = await postToBot("/send-otp", { phone: formattedPhone, otp, type });
  return result.success ? { ...result, phone: formattedPhone } : result;
}

export type OrderNotificationEvent = "NEW_ORDER" | "STATUS_UPDATE";

export interface OrderNotification {
  phone: string;
  recipient: "RESTAURANT" | "DINER";
  event: OrderNotificationEvent;
  orderNumber: string;
  restaurantName: string;
  tableNumber: string;
  status: string;
  total: number;
  items: Array<{ name: string; quantity: number }>;
  customerName?: string | null | undefined;
  notes?: string | null | undefined;
  cancelReason?: string | null | undefined;
}

/** Send a new-order or status-update WhatsApp message. Never throws. */
export async function sendWhatsAppOrderNotification(n: OrderNotification): Promise<SendWhatsAppOtpResult> {
  const formattedPhone = n.phone ? formatIndianPhone(n.phone) : null;
  if (!formattedPhone) return { success: false, error: "Invalid phone number provided" };

  const simulated = simulatedDispatch(formattedPhone, [
    `Order:       ${n.orderNumber} (${n.event} → ${n.recipient})`,
    `Status:      ${n.status}`,
  ]);
  if (simulated) return simulated;

  const result = await postToBot("/notify-order", {
    ...n,
    phone: formattedPhone,
    items: n.items.slice(0, 30).map((i) => ({ name: i.name, quantity: i.quantity })),
  });
  if (!result.success) {
    console.warn(`[WhatsApp] Order notification ${n.orderNumber} to ${n.recipient} failed: ${result.error}`);
  }
  return result.success ? { ...result, phone: formattedPhone } : result;
}
