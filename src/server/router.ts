import {
  checkEmailAvailability,
  signupUser,
  verifyUserOtp,
  sendPhoneVerificationOtp,
  verifyPhoneVerificationOtp,
  parseAndValidateIndianMobile,
  resendUserOtp,
  loginUser,
  forgotPassword,
  resetPassword,
  getCurrentUser,
  updateUserProfile,
  changeUserPassword,
  seedSuperAdmin,
} from "./auth/service";
import {
  getGoogleAuthConfig,
  verifyGoogleIdToken,
  exchangeGoogleAuthCode,
  handleGoogleAuth,
} from "./auth/google";
import { verifyAccessToken } from "./auth/security";
import { checkRateLimit, AuthRateLimits } from "./auth/rate-limiter";
import { userStore, pendingRegistrationStore } from "./auth/store";
import { checkDatabaseConnection, prisma } from "./db";
import { getPlatformSettings, updatePlatformSettings } from "./platform/service";
import { trackVisitor, getExecutiveAnalytics } from "./analytics/service";
import { APP_VERSION, BUILD_TIMESTAMP } from "../lib/version";
import {
  getOrCreateUserRestaurant,
  updateRestaurant,
  addCategory,
  renameCategory,
  deleteCategory,
  addDish,
  updateDish,
  deleteDish,
  toggleDishAvailable,
  getPublicRestaurantMenu,
  getAllRestaurantsForAdmin,
  applyPresetToRestaurant,
  getTablesForRestaurant,
  saveTableForRestaurant,
  deleteTableForRestaurant,
  bulkCreateTablesForRestaurant,
  getEffectiveStarterPresets,
  saveStarterPresets,
} from "./restaurant/service";
import {
  getCommunityRestaurants,
  getCommunityRestaurantBySlug,
} from "./community/service";
import {
  createOrder,
  getOrderById,
  getRestaurantOrders,
  updateOrderStatus,
  getRestaurantOrderStats,
} from "./orders/service";
import {
  requestServiceCall,
  getPendingServiceCalls,
  resolveServiceCall,
} from "./orders/service-calls";
import {
  extractMenuFromImage,
  applyScannedMenuToRestaurant,
} from "./ai/menu-scanner";
import {
  getShopProducts,
  saveShopProduct,
  deleteShopProduct,
  getShopOrders,
  getShopOrderByIdOrNumber,
  createShopOrder,
  updateShopOrderStatus,
  getShopReviews,
  createShopReview,
  canUserReviewProduct,
  createShopPaymentSession,
  getShopPaymentSessionById,
  getShopPaymentSessions,
  verifyPaymentSessionUtr,
  processBankCreditWebhook,
  handlePhonePeWebhook,
  adminUpdatePaymentSession,
} from "./shop/service";
import {
  sanitizeObject,
  sanitizeText,
  sanitizePrice,
  sanitizeUrl,
  sanitizeEmail,
  sanitizePhone,
} from "./security/sanitize";
import { getSafeRedirectPath } from "../lib/safe-redirect";
import { buildSessionCookieHeader, buildClearSessionCookieHeader } from "./security/headers";

function maskPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

function isOriginAllowed(origin: string | null): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (host === "scanora.app" || host.endsWith(".scanora.app")) return true;
    if (host === "scanora.in" || host.endsWith(".scanora.in")) return true;
    if (host === "scanora-official.vercel.app" || host.endsWith(".scanora-official.vercel.app")) return true;
    if (host === "scanora-app-blush.vercel.app" || (host.startsWith("scanora-") && host.endsWith(".vercel.app"))) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function getCorsHeaders(req: Request, pathname: string): Record<string, string> {
  const origin = req.headers.get("origin");

  // Public read-only endpoints allow GET/OPTIONS cleanly (QR customer menu, presets, community, catalog, version, health)
  if (
    (req.method === "GET" || req.method === "OPTIONS") &&
    (pathname.startsWith("/api/public/") ||
      pathname.startsWith("/api/community/") ||
      pathname === "/api/shop/products" ||
      pathname === "/api/shop/reviews" ||
      pathname === "/api/starter-presets" ||
      pathname === "/api/version" ||
      pathname === "/api/health")
  ) {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };
  }

  // Sensitive or authenticated endpoints: reflect origin only if allowed
  if (origin && isOriginAllowed(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Credentials": "true",
      "Vary": "Origin",
    };
  }

  return {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  // Also check cookie if present
  const cookie = req.headers.get("cookie");
  if (cookie) {
    const match = cookie.match(/scanora_token=([^;]+)/);
    if (match && match[1]) return decodeURIComponent(match[1]);
  }
  return null;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip") || "unknown";
}

/**
 * Handle all /api/* requests with high-performance native Web Request/Response
 */
export async function handleApiRoute(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const corsHeaders = getCorsHeaders(request, pathname);

  const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "X-XSS-Protection": "1; mode=block",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        ...corsHeaders,
        ...headers,
      },
    });
  };

  // Handle CORS Preflight
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    });
  }

  // Only handle /api/* routes
  if (!pathname.startsWith("/api/")) {
    return null;
  }

  const clientIp = getClientIp(request);

  try {
    // --------------------------------------------------------------------------
    // SYSTEM HEALTH & DIAGNOSTICS: /api/health
    // --------------------------------------------------------------------------
    if (pathname === "/api/health" && request.method === "GET") {
      const dbStatus = await checkDatabaseConnection();
      return json({
        status: "ok",
        platform: "Scanora",
        timestamp: new Date().toISOString(),
        database: dbStatus,
        smtp: {
          configured: Boolean(process.env["SMTP_PASS"] && process.env["SMTP_PASS"] !== ""),
        },
      });
    }

    // --------------------------------------------------------------------------
    // VERSION & UPDATE DISCOVERY: /api/version
    // --------------------------------------------------------------------------
    if (pathname === "/api/version" && request.method === "GET") {
      return json({
        success: true,
        version: APP_VERSION,
        timestamp: BUILD_TIMESTAMP,
      });
    }

    // --------------------------------------------------------------------------
    // PLATFORM SETTINGS (Public GET / Protected POST): /api/platform/settings
    // --------------------------------------------------------------------------
    if (pathname === "/api/platform/settings" && request.method === "GET") {
      const settings = await getPlatformSettings();
      return json({
        success: true,
        settings,
      });
    }

    if (pathname === "/api/platform/settings" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Unauthorized. Super Admin authentication token required." }, 401);
      }
      const payload = verifyAccessToken(token);
      if (!payload || payload.role !== "SUPER_ADMIN") {
        return json({ error: "Forbidden. Super Admin access privileges required." }, 403);
      }

      const body = await request.json().catch(() => ({}));
      const settingsToUpdate = body.settings || body;
      const updated = await updatePlatformSettings(settingsToUpdate);
      return json({
        success: true,
        message: "Platform settings updated and persisted to PostgreSQL",
        settings: updated,
      });
    }

    // --------------------------------------------------------------------------
    // STARTER PRESETS (Public GET): /api/starter-presets
    // --------------------------------------------------------------------------
    if (pathname === "/api/starter-presets" && request.method === "GET") {
      const presets = await getEffectiveStarterPresets();
      const settings = await getPlatformSettings();
      return json({
        success: true,
        presets,
        defaultPresetId: settings.defaultStarterPreset || "dhaba",
      });
    }

    // --------------------------------------------------------------------------
    // 0. CHECK EMAIL: POST /api/auth/check-email (Ultra-fast real-time check)
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/check-email" && request.method === "POST") {
      const rate = checkRateLimit(`check_email:${clientIp}`, AuthRateLimits.CHECK_EMAIL);
      if (!rate.allowed) {
        return json(
          { error: `Too many requests. Please wait ${rate.resetInSeconds}s before checking another email.` },
          429
        );
      }
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await checkEmailAvailability(body.email || "");
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 0b. GOOGLE OAUTH: GET /api/auth/google/config (Client ID configuration)
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/google/config" && request.method === "GET") {
      return json({ success: true, data: getGoogleAuthConfig() });
    }

    // --------------------------------------------------------------------------
    // 0c. GOOGLE AUTHENTICATION: POST /api/auth/google (One-Click Login / Signup)
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/google" && request.method === "POST") {
      const rate = checkRateLimit(`google_auth:${clientIp}`, AuthRateLimits.LOGIN);
      if (!rate.allowed) {
        return json(
          { success: false, error: `Too many authentication attempts. Try again in ${rate.resetInSeconds}s.` },
          429
        );
      }

      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);

      let googleUser = null;

      // 1. Client-Side GIS Credential (ID Token)
      if (body.credential && typeof body.credential === "string") {
        googleUser = await verifyGoogleIdToken(body.credential);
        if (!googleUser) {
          return json(
            { success: false, error: "Invalid or expired Google authentication credential. Please try again." },
            401
          );
        }
      }
      // 2. Authorization Code (Standard OAuth2 Redirect)
      else if (body.code && typeof body.code === "string") {
        const origin = url.origin;
        const redirectUri = `${origin}/api/auth/google/callback`;
        googleUser = await exchangeGoogleAuthCode({
          code: body.code,
          redirectUri,
        });
        if (!googleUser) {
          return json(
            { success: false, error: "Failed to exchange Google authorization code. Please try again." },
            401
          );
        }
      }
      // 3. Demo / Development Testing Mode (STRICTLY disallowed in production)
      else if (
        body.demoEmail &&
        process.env["NODE_ENV"] !== "production" &&
        !getGoogleAuthConfig().configured
      ) {
        const demoEmailClean = String(body.demoEmail).toLowerCase().trim();
        const adminEmail = (process.env["SUPER_ADMIN_EMAIL"] || "").toLowerCase().trim();
        if (adminEmail && demoEmailClean === adminEmail) {
          return json({ success: false, error: "Demo bypass cannot impersonate administrator accounts." }, 403);
        }
        googleUser = {
          email: demoEmailClean,
          fullName: String(body.demoName || "Google Verified User").trim(),
          emailVerified: true,
        };
      } else {
        return json(
          {
            success: false,
            error: "Missing valid Google authentication credential. Please use the Google sign-in button.",
          },
          400
        );
      }

      const res = await handleGoogleAuth({ googleUser, clientIp });
      const cookieHeaders: Record<string, string> = res.data?.token
        ? { "Set-Cookie": buildSessionCookieHeader(res.data.token, request) }
        : {};

      return json(res, res.status, cookieHeaders);
    }

    // --------------------------------------------------------------------------
    // 0d. GOOGLE REDIRECT: GET /api/auth/google/redirect
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/google/redirect" && request.method === "GET") {
      const config = getGoogleAuthConfig();
      if (!config.clientId) {
        return new Response(
          "Google Sign-In is not configured yet. Please configure GOOGLE_CLIENT_ID in .env.",
          { status: 400 }
        );
      }
      const customRedirect = getSafeRedirectPath(url.searchParams.get("redirect"), "");
      const origin = url.origin;
      const redirectUri = encodeURIComponent(`${origin}/api/auth/google/callback`);
      const stateParam = customRedirect ? `&state=${encodeURIComponent(customRedirect)}` : "";
      const googleOAuthUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
        config.clientId
      )}&redirect_uri=${redirectUri}&response_type=code&scope=openid%20email%20profile&access_type=offline&prompt=select_account${stateParam}`;

      return new Response(null, {
        status: 302,
        headers: { Location: googleOAuthUrl },
      });
    }

    // --------------------------------------------------------------------------
    // 0e. GOOGLE CALLBACK: GET /api/auth/google/callback
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/google/callback" && request.method === "GET") {
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      const safeState = getSafeRedirectPath(url.searchParams.get("state"), "");
      if (error || !code) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: `/auth?error=${encodeURIComponent(error || "Google sign-in was cancelled.")}${
              safeState ? `&redirect=${encodeURIComponent(safeState)}` : ""
            }`,
          },
        });
      }

      const origin = url.origin;
      const redirectUri = `${origin}/api/auth/google/callback`;
      const googleUser = await exchangeGoogleAuthCode({ code, redirectUri });

      if (!googleUser) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: `/auth?error=${encodeURIComponent("Failed to verify Google account credentials.")}`,
          },
        });
      }

      const res = await handleGoogleAuth({ googleUser, clientIp });
      if (!res.success || !res.data?.token) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: `/auth?error=${encodeURIComponent(res.error || "Authentication failed.")}`,
          },
        });
      }

      const targetPath = safeState || (res.data.user?.role === "SUPER_ADMIN" ? "/admin" : "/dashboard");
      return new Response(null, {
        status: 302,
        headers: {
          Location: `/auth?google_token=${encodeURIComponent(
            res.data.token
          )}&redirect=${encodeURIComponent(targetPath)}`,
          "Set-Cookie": buildSessionCookieHeader(res.data.token, request),
        },
      });
    }

    // --------------------------------------------------------------------------
    // 1. SIGNUP: POST /api/auth/signup
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/signup" && request.method === "POST") {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await signupUser({
        email: body.email,
        password: body.password,
        fullName: body.fullName,
        phone: body.phone,
        clientIp,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 2. VERIFY OTP: POST /api/auth/verify-otp
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/verify-otp" && request.method === "POST") {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await verifyUserOtp({
        email: body.email,
        otp: body.otp,
        type: body.type || "SIGNUP",
        clientIp,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 3. RESEND OTP: POST /api/auth/resend-otp
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/resend-otp" && request.method === "POST") {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await resendUserOtp({
        email: body.email,
        identifier: body.identifier,
        phone: body.phone,
        channel: body.channel,
        type: body.type || "SIGNUP",
        clientIp,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 2b. SEND PHONE OTP: POST /api/auth/send-phone-otp & /api/auth/profile/send-phone-otp
    // --------------------------------------------------------------------------
    if (
      (pathname === "/api/auth/send-phone-otp" || pathname === "/api/auth/profile/send-phone-otp") &&
      request.method === "POST"
    ) {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);

      let targetEmail = body.email;
      const token = extractBearerToken(request);
      if (token) {
        const auth = verifyAccessToken(token);
        if (auth?.email) targetEmail = auth.email;
      }

      if (!targetEmail) {
        return json({ error: "Email or authentication required." }, 400);
      }

      const res = await sendPhoneVerificationOtp({
        email: targetEmail,
        phone: body.phone,
        clientIp,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 2c. VERIFY PHONE OTP: POST /api/auth/verify-phone-otp & /api/auth/profile/verify-phone-otp
    // --------------------------------------------------------------------------
    if (
      (pathname === "/api/auth/verify-phone-otp" || pathname === "/api/auth/profile/verify-phone-otp") &&
      request.method === "POST"
    ) {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);

      let targetEmail = body.email;
      const token = extractBearerToken(request);
      if (token) {
        const auth = verifyAccessToken(token);
        if (auth?.email) targetEmail = auth.email;
      }

      if (!targetEmail) {
        return json({ error: "Email or authentication required." }, 400);
      }

      const res = await verifyPhoneVerificationOtp({
        email: targetEmail,
        phone: body.phone,
        otp: body.otp,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 4. LOGIN: POST /api/auth/login
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/login" && request.method === "POST") {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await loginUser({
        identifier: body.identifier || body.email,
        email: body.email,
        password: body.password,
        clientIp,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 5. FORGOT PASSWORD: POST /api/auth/forgot-password
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/forgot-password" && request.method === "POST") {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await forgotPassword({
        identifier: body.identifier || body.email,
        email: body.email,
        channel: body.channel,
        clientIp,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 6. RESET PASSWORD: POST /api/auth/reset-password
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/reset-password" && request.method === "POST") {
      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await resetPassword({
        email: body.email,
        identifier: body.identifier,
        otp: body.otp,
        newPassword: body.newPassword,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 7. LOGOUT: POST /api/auth/logout
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/logout" && request.method === "POST") {
      return json(
        { success: true, message: "Logged out successfully." },
        200,
        { "Set-Cookie": buildClearSessionCookieHeader(request) }
      );
    }

    // --------------------------------------------------------------------------
    // 8. GET CURRENT USER: GET /api/auth/me
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/me" && request.method === "GET") {
      const token = extractBearerToken(request);
      const res = await getCurrentUser(token);
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 9. UPDATE USER PROFILE: POST /api/auth/profile/update
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/profile/update" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (!token) return json({ error: "Authentication required." }, 401);
      const auth = verifyAccessToken(token);
      if (!auth) return json({ error: "Session expired. Please log in again." }, 401);

      const rate = checkRateLimit(`profile:${auth.userId}:${clientIp}`, AuthRateLimits.PROFILE_UPDATE);
      if (!rate.allowed) {
        return json({ error: `Too many profile updates. Please wait ${rate.resetInSeconds}s.` }, 429);
      }

      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);

      // Security: Check if user is attempting to change phone number without OTP verification
      const currentUser = await userStore.findById(auth.userId);
      if (body.phone !== undefined && body.phone !== null) {
        const cleanNew = body.phone.replace(/\D/g, "").slice(-10);
        const cleanExisting = currentUser?.phone ? currentUser.phone.replace(/\D/g, "").slice(-10) : "";
        if (cleanNew && cleanNew !== cleanExisting) {
          return json({
            error: "Changing mobile number requires WhatsApp OTP verification. Please click 'Verify via WhatsApp' to verify your number.",
          }, 400);
        }
      }

      const res = await updateUserProfile({
        userId: auth.userId,
        fullName: body.fullName,
        email: body.email,
        restaurantName: body.restaurantName,
        phone: body.phone,
        whatsapp: body.whatsapp,
        logoUrl: body.logoUrl,
        coverUrl: body.coverUrl,
        address: body.address,
        description: body.description,
        hours: body.hours,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // 10. CHANGE PASSWORD: POST /api/auth/profile/change-password
    // --------------------------------------------------------------------------
    if (pathname === "/api/auth/profile/change-password" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (!token) return json({ error: "Authentication required." }, 401);
      const auth = verifyAccessToken(token);
      if (!auth) return json({ error: "Session expired. Please log in again." }, 401);

      const rate = checkRateLimit(`pwd:${auth.userId}:${clientIp}`, AuthRateLimits.CHANGE_PASSWORD);
      if (!rate.allowed) {
        return json({ error: `Too many password change attempts. Please wait ${rate.resetInSeconds}s.` }, 429);
      }

      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const res = await changeUserPassword({
        userId: auth.userId,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
      });
      return json(res, res.status);
    }

    // --------------------------------------------------------------------------
    // PUBLIC CUSTOMER QR SCAN: GET /api/public/menu/:slug
    // --------------------------------------------------------------------------
    if (pathname.startsWith("/api/public/menu/") && request.method === "GET") {
      const slug = pathname.replace("/api/public/menu/", "").trim();
      const table = url.searchParams.get("table") || undefined;
      const menu = await getPublicRestaurantMenu(slug, table, clientIp);
      if (!menu) {
        return json({ error: "Restaurant menu not found or currently paused." }, 404);
      }
      return json(
        { success: true, ...menu },
        200,
        { "Cache-Control": "public, max-age=15, stale-while-revalidate=60" }
      );
    }

    // --------------------------------------------------------------------------
    // PUBLIC RESTAURANT COMMUNITY DIRECTORY: GET /api/community/restaurants
    // --------------------------------------------------------------------------
    if (pathname === "/api/community/restaurants" && request.method === "GET") {
      const q = url.searchParams.get("q") || undefined;
      const city = url.searchParams.get("city") || undefined;
      const veg = url.searchParams.get("veg") === "true";
      const sort = (url.searchParams.get("sort") || "popular") as any;
      const limit = Number(url.searchParams.get("limit") || "60");

      const queryParams: {
        search?: string;
        city?: string;
        vegOnly?: boolean;
        sort?: "popular" | "views" | "visits" | "newest" | "name";
        limit?: number;
      } = {
        vegOnly: veg,
        sort,
        limit,
      };
      if (q) queryParams.search = q;
      if (city) queryParams.city = city;

      const res = await getCommunityRestaurants(queryParams);
      return json({ success: true, ...res });
    }

    // --------------------------------------------------------------------------
    // PUBLIC RESTAURANT STOREFRONT PROFILE: GET /api/community/restaurant/:slug
    // --------------------------------------------------------------------------
    if (pathname.startsWith("/api/community/restaurant/") && request.method === "GET") {
      const slug = pathname.replace("/api/community/restaurant/", "").trim();
      const restaurant = await getCommunityRestaurantBySlug(slug);
      if (!restaurant) {
        return json({ error: "Restaurant not found or currently unavailable." }, 404);
      }
      return json({ success: true, restaurant });
    }

    // --------------------------------------------------------------------------
    // PUBLIC DINE-IN ORDERS: POST /api/orders/place & GET /api/orders/track
    // --------------------------------------------------------------------------
    if (pathname === "/api/orders/place" && request.method === "POST") {
      const rate = checkRateLimit(`order:${clientIp}`, { windowMs: 60 * 1000, max: 30 });
      if (!rate.allowed) {
        return json(
          { error: `Too many order requests. Please wait ${rate.resetInSeconds}s.` },
          429
        );
      }
      const rawBody = await request.json().catch(() => ({}));
      const res = await createOrder({
        restaurantId: rawBody.restaurantId,
        slug: rawBody.slug,
        tableNumber: rawBody.tableNumber,
        customerName: rawBody.customerName,
        customerPhone: rawBody.customerPhone,
        notes: rawBody.notes,
        items: rawBody.items || [],
      });
      return json(res, res.status);
    }

    if (pathname === "/api/orders/track" && request.method === "GET") {
      const orderId = url.searchParams.get("orderId") || "";
      const order = await getOrderById(orderId);
      if (!order) {
        return json({ error: "Order not found." }, 404);
      }

      const token = extractBearerToken(request);
      const auth = token ? verifyAccessToken(token) : null;
      let isPrivilegedViewer = auth?.role === "SUPER_ADMIN";
      if (!isPrivilegedViewer && auth?.userId && order.restaurantId) {
        const owned = await prisma.restaurant
          .findFirst({ where: { id: order.restaurantId, ownerId: auth.userId }, select: { id: true } })
          .catch(() => null);
        if (owned) isPrivilegedViewer = true;
      }

      const safeOrder = isPrivilegedViewer
        ? order
        : {
            ...order,
            customerPhone: maskPhone(order.customerPhone),
          };
      return json({ success: true, order: safeOrder });
    }

    // --------------------------------------------------------------------------
    // PUBLIC SERVICE / WAITER CALL: POST /api/public/service-call
    // --------------------------------------------------------------------------
    if (pathname === "/api/public/service-call" && request.method === "POST") {
      const rate = checkRateLimit(`service_call:${clientIp}`, { windowMs: 60 * 1000, max: 20 });
      if (!rate.allowed) {
        return json(
          { error: `Please wait ${rate.resetInSeconds}s before sending another alert.` },
          429
        );
      }
      const rawBody = await request.json().catch(() => ({}));
      let restaurantId = rawBody.restaurantId;
      if (!restaurantId && rawBody.slug) {
        const rest = await prisma.restaurant.findUnique({
          where: { slug: rawBody.slug },
          select: { id: true },
        });
        if (rest) restaurantId = rest.id;
      }
      if (!restaurantId) {
        return json({ error: "Restaurant not found" }, 404);
      }
      const res = requestServiceCall({
        restaurantId,
        tableNumber: rawBody.tableNumber || "1",
        reason: rawBody.reason || "waiter",
        customNotes: rawBody.customNotes,
      });
      return json({ success: true, call: res.call, isDuplicate: res.isDuplicate });
    }

    // --------------------------------------------------------------------------
    // LOUD STUDIO HD VOICE TTS (Google Assistant Neural Hindi Voice Stream): GET /api/voice/tts
    // --------------------------------------------------------------------------
    if (pathname === "/api/voice/tts" && request.method === "GET") {
      const text = url.searchParams.get("text") || "";
      if (!text || text.length > 250) {
        return json({ error: "Missing or invalid text parameter (max 250 chars)" }, 400);
      }

      try {
        const googleTtsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=hi&client=tw-ob&q=${encodeURIComponent(text)}`;
        const ttsRes = await fetch(googleTtsUrl, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            Referer: "https://translate.google.com/",
          },
          signal: AbortSignal.timeout(6000),
        });

        if (!ttsRes.ok) {
          return json({ error: "Upstream TTS service error" }, 502);
        }

        const audioBuffer = await ttsRes.arrayBuffer();
        return new Response(audioBuffer, {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
            "Content-Length": String(audioBuffer.byteLength),
          },
        });
      } catch (err: any) {
        return json({ error: "Failed to generate voice audio: " + (err?.message || String(err)) }, 500);
      }
    }

    // --------------------------------------------------------------------------
    // USER STATUS / VERIFICATION: GET /api/user/status & GET /api/auth/me
    // --------------------------------------------------------------------------
    if ((pathname === "/api/user/status" || pathname === "/api/auth/me") && request.method === "GET") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Authentication required", code: "UNAUTHORIZED" }, 401);
      }
      const auth = verifyAccessToken(token);
      if (!auth) {
        return json({ error: "Session expired. Please log in again.", code: "TOKEN_EXPIRED" }, 401);
      }
      const user = await userStore.findById(auth.userId);
      if (!user) {
        return json({
          error: "Session expired or user account not found. Please log in again.",
          code: "UNAUTHORIZED",
        }, 401);
      }
      if (user.deletedAt) {
        return json({
          error: "Scanora Official: Your account has been deleted by administration.",
          code: "ACCOUNT_DELETED",
          isDeleted: true,
        }, 403);
      }
      if (user.isBanned) {
        return json({
          error: user.banReason || "Your account has been suspended by Scanora Administration.",
          code: "ACCOUNT_BANNED",
          isBanned: true,
          banReason: user.banReason,
        }, 403);
      }
      return json({
        success: true,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          phone: user.phone,
          role: user.role,
          isVerified: user.isVerified,
        },
      });
    }

    // --------------------------------------------------------------------------
    // RESTAURANT OWNER APIs (Protected with JWT)
    // --------------------------------------------------------------------------
    if (pathname.startsWith("/api/restaurant/")) {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Authentication required. Please log in." }, 401);
      }
      const auth = verifyAccessToken(token);
      if (!auth) {
        return json({ error: "Session expired. Please log in again." }, 401);
      }

      // Live verification of account status against database
      const user = await userStore.findById(auth.userId);
      if (!user) {
        return json({
          error: "Session expired or user account not found. Please log in again.",
          code: "UNAUTHORIZED",
        }, 401);
      }
      if (user.deletedAt) {
        return json({
          error: "Scanora Official: Your account has been deleted by administration.",
          code: "ACCOUNT_DELETED",
          isDeleted: true,
        }, 403);
      }
      if (user.isBanned) {
        return json({
          error: user.banReason || "Your account has been suspended by Scanora Administration.",
          code: "ACCOUNT_BANNED",
          isBanned: true,
          banReason: user.banReason,
        }, 403);
      }

      // 1. GET /api/restaurant/my-menu
      if (pathname === "/api/restaurant/my-menu" && request.method === "GET") {
        const menu = await getOrCreateUserRestaurant(auth.userId, auth.email, auth.fullName, auth.role);
        return json(
          { success: true, ...menu },
          200,
          { "Cache-Control": "private, max-age=10, stale-while-revalidate=60" }
        );
      }

      // 2. POST /api/restaurant/update
      if (pathname === "/api/restaurant/update" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);

        // Security: Prevent updating restaurant phone to an unverified number
        if (body.phone !== undefined && body.phone !== null) {
          const user = await userStore.findById(auth.userId);
          const cleanNew = body.phone.replace(/\D/g, "").slice(-10);
          const cleanUserPhone = user?.phone ? user.phone.replace(/\D/g, "").slice(-10) : "";
          if (cleanNew && cleanNew !== cleanUserPhone) {
            delete body.phone; // Do not allow unverified phone overwrite
          }
        }

        const updated = await updateRestaurant(auth.userId, body);
        return json({ success: true, message: "Restaurant profile saved.", restaurant: updated });
      }

      // 3. POST /api/restaurant/category/add
      if (pathname === "/api/restaurant/category/add" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.name?.trim()) {
          return json({ error: "Category name is required" }, 400);
        }
        const cat = await addCategory(auth.userId, body.name);
        return json({ success: true, category: cat });
      }

      // 4. POST /api/restaurant/category/rename
      if (pathname === "/api/restaurant/category/rename" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.id || !body.name?.trim()) {
          return json({ error: "Category ID and name are required" }, 400);
        }
        await renameCategory(auth.userId, body.id, body.name);
        return json({ success: true, message: "Category renamed" });
      }

      // 5. POST /api/restaurant/category/delete
      if (pathname === "/api/restaurant/category/delete" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.id) {
          return json({ error: "Category ID required" }, 400);
        }
        await deleteCategory(auth.userId, body.id);
        return json({ success: true, message: "Category deleted" });
      }

      // 6. POST /api/restaurant/item/add
      if (pathname === "/api/restaurant/item/add" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.name?.trim() || !body.categoryId) {
          return json({ error: "Dish name and category are required" }, 400);
        }
        const item = await addDish(auth.userId, {
          categoryId: body.categoryId,
          name: body.name,
          price: Number(body.price) || 0,
          description: body.description,
          imageUrl: body.imageUrl,
          isVeg: body.isVeg ?? true,
        });
        return json({ success: true, item });
      }

      // 7. POST /api/restaurant/item/update
      if (pathname === "/api/restaurant/item/update" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.id) {
          return json({ error: "Item ID required" }, 400);
        }
        const item = await updateDish(auth.userId, body.id, body.updates || {});
        return json({ success: true, item });
      }

      // 8. POST /api/restaurant/item/delete
      if (pathname === "/api/restaurant/item/delete" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.id) {
          return json({ error: "Item ID required" }, 400);
        }
        await deleteDish(auth.userId, body.id);
        return json({ success: true, message: "Dish removed" });
      }

      // 9. POST /api/restaurant/item/toggle-available
      if (pathname === "/api/restaurant/item/toggle-available" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.id) {
          return json({ error: "Item ID required" }, 400);
        }
        const updated = await toggleDishAvailable(auth.userId, body.id);
        return json({ success: true, item: updated });
      }

      // 10. POST /api/restaurant/preset (Load complete starter pack directly into database)
      if (pathname === "/api/restaurant/preset" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.presetId) {
          return json({ error: "Preset ID required" }, 400);
        }
        const mode = body.mode === "replace" ? "replace" : "merge";
        const updated = await applyPresetToRestaurant(auth.userId, body.presetId, mode);
        return json({
          success: true,
          message: mode === "merge" ? "Starter menu pack merged into existing menu." : "Starter menu pack loaded.",
          ...updated,
        });
      }

      // 11. GET /api/restaurant/tables
      if (pathname === "/api/restaurant/tables" && request.method === "GET") {
        const tables = await getTablesForRestaurant(auth.userId);
        return json({ success: true, tables });
      }

      // 12. POST /api/restaurant/tables/save
      if (pathname === "/api/restaurant/tables/save" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.tableNumber?.trim()) {
          return json({ error: "Table number is required" }, 400);
        }
        const table = await saveTableForRestaurant(auth.userId, body.tableNumber, body.label);
        return json({ success: true, table });
      }

      // 13. POST /api/restaurant/tables/delete
      if (pathname === "/api/restaurant/tables/delete" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        if (!body.id) {
          return json({ error: "Table ID is required" }, 400);
        }
        await deleteTableForRestaurant(auth.userId, body.id);
        return json({ success: true, message: "Table removed" });
      }

      // 14. POST /api/restaurant/tables/bulk
      if (pathname === "/api/restaurant/tables/bulk" && request.method === "POST") {
        const rawBody = await request.json().catch(() => ({}));
        const body = sanitizeObject(rawBody);
        const count = Number(body.count) || 10;
        const start = Number(body.start) || 1;
        const prefix = body.prefix || "Table ";
        const tables = await bulkCreateTablesForRestaurant(auth.userId, count, prefix, start);
        return json({ success: true, tables });
      }

      // 15. GET /api/restaurant/orders (Live and Historical Table Orders)
      if (pathname === "/api/restaurant/orders" && request.method === "GET") {
        const userRest = await getOrCreateUserRestaurant(auth.userId, auth.email);
        const restaurantId = (userRest as any)?.restaurant?.id || (userRest as any)?.id;
        if (!restaurantId) {
          return json({ error: "No restaurant found for this account" }, 404);
        }
        const status = url.searchParams.get("status") || undefined;
        const table = url.searchParams.get("table") || undefined;
        const limit = Number(url.searchParams.get("limit") || "100");
        const orders = await getRestaurantOrders({
          restaurantId,
          status,
          tableNumber: table,
          limit,
        });
        const serviceCalls = getPendingServiceCalls(restaurantId);
        return json({ success: true, orders, serviceCalls });
      }

      // 16. POST /api/restaurant/orders/update-status (Update status: PREPARING, SERVED, COMPLETED, CANCELLED)
      if (pathname === "/api/restaurant/orders/update-status" && request.method === "POST") {
        const userRest = await getOrCreateUserRestaurant(auth.userId, auth.email);
        const restaurantId = (userRest as any)?.restaurant?.id || (userRest as any)?.id;
        if (!restaurantId) {
          return json({ error: "No restaurant found for this account" }, 404);
        }
        const rawBody = await request.json().catch(() => ({}));
        const res = await updateOrderStatus({
          orderId: rawBody.orderId,
          restaurantId,
          status: rawBody.status,
          paymentStatus: rawBody.paymentStatus,
          cancelReason: rawBody.cancelReason,
        });
        return json(res, res.status);
      }

      // 16b. POST /api/restaurant/service-calls/resolve (Acknowledge / Mark Attended)
      if (pathname === "/api/restaurant/service-calls/resolve" && request.method === "POST") {
        const userRest = await getOrCreateUserRestaurant(auth.userId, auth.email);
        const restaurantId = (userRest as any)?.restaurant?.id || (userRest as any)?.id;
        if (!restaurantId) {
          return json({ error: "No restaurant found for this account" }, 404);
        }
        const rawBody = await request.json().catch(() => ({}));
        const callId = rawBody.callId;
        if (!callId) {
          return json({ error: "callId is required" }, 400);
        }
        const ok = resolveServiceCall(restaurantId, callId);
        return json({ success: ok, serviceCalls: getPendingServiceCalls(restaurantId) });
      }

      // 17. GET /api/restaurant/orders/stats (Live Active Orders, Today Revenue, Tables)
      if (pathname === "/api/restaurant/orders/stats" && request.method === "GET") {
        const userRest = await getOrCreateUserRestaurant(auth.userId, auth.email);
        const restaurantId = (userRest as any)?.restaurant?.id || (userRest as any)?.id;
        if (!restaurantId) {
          return json({ error: "No restaurant found for this account" }, 404);
        }
        const stats = await getRestaurantOrderStats(restaurantId);
        return json({ success: true, stats });
      }

      // 18. POST /api/restaurant/ai-menu/scan (AI Vision Menu Digitizer)
      if (pathname === "/api/restaurant/ai-menu/scan" && request.method === "POST") {
        const rate = checkRateLimit(`ai_scan:${auth.userId}`, { windowMs: 60 * 1000, max: 20 });
        if (!rate.allowed) {
          return json({ error: `Too many AI scan requests. Please wait ${rate.resetInSeconds}s.` }, 429);
        }
        const rawBody = await request.json().catch(() => ({}));
        if (!rawBody.imageBase64 || typeof rawBody.imageBase64 !== "string") {
          return json({ error: "Image file or base64 data required" }, 400);
        }
        if (rawBody.imageBase64.length > 8 * 1024 * 1024) {
          return json({ error: "Image payload too large. Please upload a photo smaller than 6MB." }, 413);
        }
        const res = await extractMenuFromImage(rawBody.imageBase64, rawBody.mimeType);
        return json(res, res.status);
      }

      // 19. POST /api/restaurant/ai-menu/apply (Save Extracted Menu into Database)
      if (pathname === "/api/restaurant/ai-menu/apply" && request.method === "POST") {
        const userRest = await getOrCreateUserRestaurant(auth.userId, auth.email);
        const restaurantId = (userRest as any)?.restaurant?.id || (userRest as any)?.id;
        if (!restaurantId) {
          return json({ error: "No restaurant found for this account" }, 404);
        }
        const rawBody = await request.json().catch(() => ({}));
        const mode = rawBody.mode === "replace" ? "replace" : "append";
        const res = await applyScannedMenuToRestaurant({
          userId: auth.userId,
          restaurantId,
          mode,
          categories: rawBody.categories || [],
        });
        return json(res, res.status);
      }

      // 19b. POST /api/restaurant/restore-backup (1-Click Restore from Exported Scanora JSON Backup)
      if (pathname === "/api/restaurant/restore-backup" && request.method === "POST") {
        const rate = checkRateLimit(`restore_backup:${auth.userId}`, { windowMs: 60 * 1000, max: 10 });
        if (!rate.allowed) {
          return json({ error: `Too many restore attempts. Please wait ${rate.resetInSeconds}s.` }, 429);
        }
        const userRest = await getOrCreateUserRestaurant(auth.userId, auth.email);
        const restaurantId = (userRest as any)?.restaurant?.id || (userRest as any)?.id;
        if (!restaurantId) {
          return json({ error: "No restaurant found for this account" }, 404);
        }

        const rawBody = await request.json().catch(() => ({}));
        const mode = rawBody.mode === "replace" ? "replace" : "append";
        const rawCategories = Array.isArray(rawBody.categories)
          ? rawBody.categories
          : Array.isArray(rawBody.menu)
          ? rawBody.menu
          : Array.isArray(rawBody.backup?.menu)
          ? rawBody.backup.menu
          : [];

        if (!Array.isArray(rawCategories) || rawCategories.length === 0) {
          return json(
            { error: "Invalid backup file. Expected Scanora JSON backup containing categories and items." },
            400
          );
        }

        const sanitizedCategories = rawCategories.slice(0, 60).map((cat: any) => ({
          name: sanitizeText(cat?.name || cat?.categoryName || "General Menu", 80),
          items: (Array.isArray(cat?.items) ? cat.items : []).slice(0, 200).map((it: any) => ({
            name: sanitizeText(it?.name || "Dish", 120),
            description: it?.description ? sanitizeText(it.description, 400) : null,
            price: sanitizePrice(it?.price),
            isVeg: it?.isVeg !== false && it?.is_veg !== false,
            available: it?.available !== false && it?.is_available !== false,
            imageUrl: sanitizeUrl(it?.imageUrl || it?.image_url),
          })),
        }));

        const res = await applyScannedMenuToRestaurant({
          userId: auth.userId,
          restaurantId,
          mode,
          categories: sanitizedCategories,
        });
        return json(res, res.status);
      }
    }

    // --------------------------------------------------------------------------
    // 8. PUBLIC CONTACT & SUPPORT TICKET SUBMISSION
    // --------------------------------------------------------------------------
    if ((pathname === "/api/support/ticket" || pathname === "/api/contact/submit") && request.method === "POST") {
      const rate = checkRateLimit(`contact:${clientIp}`, AuthRateLimits.CONTACT);
      if (!rate.allowed) {
        return json(
          { error: `Too many submissions. Please wait ${rate.resetInSeconds}s before submitting again.` },
          429
        );
      }

      const body = await request.json().catch(() => ({}));
      const messageContent = (body.description || body.message || "").trim().slice(0, 3000);
      const subjectContent = (body.subject || body.category || "General Support Inquiry").trim().slice(0, 200);

      if (!messageContent) {
        return json({ error: "Message content is required" }, 400);
      }

      const token = extractBearerToken(request);
      let userId: string | null = null;
      let restaurantId: string | null = null;
      if (token) {
        const auth = verifyAccessToken(token);
        if (auth) {
          userId = auth.userId;
          const r = await prisma.restaurant.findFirst({ where: { ownerId: auth.userId } });
          if (r) restaurantId = r.id;
        }
      }

      const ticketId = `TKT-${Math.floor(1000 + Math.random() * 9000)}`;
      const rawAdditionalInfo = (body.additionalInfo || "").trim().slice(0, 2000);
      const combinedDescription = rawAdditionalInfo
        ? `${messageContent}\n\n[Additional Context]\n${rawAdditionalInfo}`
        : messageContent;

      const ticket = await prisma.supportTicket.create({
        data: {
          id: ticketId,
          userId,
          restaurantId,
          restaurantName: (body.restaurantName?.trim() || body.restaurant?.trim() || "Scanora Guest / Partner").slice(0, 150),
          ownerEmail: (body.ownerEmail?.trim() || body.email?.trim() || "scanoraofficial@gmail.com").slice(0, 150),
          ownerPhone: (body.ownerPhone?.trim() || body.phone?.trim() || "").slice(0, 30) || null,
          category: (body.category || "General Support").slice(0, 100),
          subject: subjectContent,
          description: combinedDescription,
          priority: body.priority === "high" || body.priority === "urgent" ? body.priority : "medium",
          status: "open",
        },
      });

      return json({
        success: true,
        ticketId: ticket.id,
        ticket,
        message: "Your message has been received! Our support team will get back to you shortly.",
      });
    }

    // --------------------------------------------------------------------------
    // 8.1 PUBLIC CUSTOMER FEEDBACK SUBMISSION
    // --------------------------------------------------------------------------
    if (pathname === "/api/feedback/submit" && request.method === "POST") {
      const rate = checkRateLimit(`feedback:${clientIp}`, AuthRateLimits.FEEDBACK);
      if (!rate.allowed) {
        return json(
          { error: `Too many submissions. Please wait ${rate.resetInSeconds}s before sending more feedback.` },
          429
        );
      }

      const body = await request.json().catch(() => ({}));
      const message = (body.message || body.feedback || "").trim().slice(0, 2000);
      const rating = Math.min(5, Math.max(1, Number(body.rating) || 5));

      if (!message && !body.rating) {
        return json({ error: "Please provide a rating or feedback message" }, 400);
      }

      const feedbackId = `FB-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
      const feedbackItem = {
        id: feedbackId,
        name: (body.name?.trim() || "Verified Diner / Partner").slice(0, 100),
        email: (body.email?.trim() || "").slice(0, 150) || null,
        phone: (body.phone?.trim() || "").slice(0, 30) || null,
        restaurantName: (body.restaurantName?.trim() || body.restaurant?.trim() || "Scanora Hospitality").slice(0, 150),
        rating,
        category: (body.category || "Overall Experience").slice(0, 100),
        message: message || "No written remarks provided.",
        recommend: body.recommend !== false,
        wouldRecommend: body.recommend !== false,
        createdAt: new Date().toISOString(),
      };

      // 1. Store in PlatformSetting under key "scanora_feedbacks"
      let existingFeedbacks: any[] = [];
      try {
        const setting = await prisma.platformSetting.findUnique({
          where: { key: "scanora_feedbacks" },
        });
        if (setting && Array.isArray(setting.value)) {
          existingFeedbacks = setting.value;
        }
      } catch (err) {
        console.error("Error loading feedbacks from platformSetting:", err);
      }

      const updatedFeedbacks = [feedbackItem, ...existingFeedbacks];
      await prisma.platformSetting.upsert({
        where: { key: "scanora_feedbacks" },
        create: {
          key: "scanora_feedbacks",
          value: updatedFeedbacks,
        },
        update: {
          value: updatedFeedbacks,
        },
      });

      // 2. Also register a record in support tickets so it shows in support metrics
      try {
        await prisma.supportTicket.create({
          data: {
            id: `TKT-${feedbackId.slice(-6)}`,
            restaurantName: feedbackItem.restaurantName,
            ownerEmail: feedbackItem.email || "feedback@scanora.app",
            ownerPhone: feedbackItem.phone,
            category: "Customer Feedback",
            subject: `[${rating}★ Feedback] ${feedbackItem.category}`,
            description: `Rating: ${rating}/5 Stars\nWould Recommend: ${feedbackItem.recommend ? "Yes" : "No"}\n\nFeedback:\n${feedbackItem.message}`,
            priority: rating <= 2 ? "high" : "low",
            status: "resolved",
          },
        });
      } catch (err) {
        console.error("Error creating feedback support ticket mirror:", err);
      }

      return json({
        success: true,
        feedbackId,
        message: "Thank you for sharing your feedback! We truly appreciate your support.",
      });
    }

    // --------------------------------------------------------------------------
    // 8.2 PUBLIC VISITOR & META ADS ANALYTICS BEACON: POST /api/analytics/track
    // --------------------------------------------------------------------------
    if (pathname === "/api/analytics/track" && request.method === "POST") {
      const rate = checkRateLimit(`track:${clientIp}`, AuthRateLimits.TRACK_ANALYTICS);
      if (!rate.allowed) {
        return json({ success: true, live: 1 });
      }

      const rawBody = await request.json().catch(() => ({}));
      const body = sanitizeObject(rawBody);
      const userAgent = request.headers.get("user-agent") || "";
      const isMobile = userAgent.toLowerCase().includes("mobi") || userAgent.toLowerCase().includes("android") || userAgent.toLowerCase().includes("iphone");

      const cleanReferrer = (body.referrer ? sanitizeUrl(body.referrer) : null) || request.headers.get("referer");

      const res = await trackVisitor({
        path: sanitizeText(body.path || "/", 100),
        ...(body.source ? { source: sanitizeText(body.source, 50) } : {}),
        ...(body.medium ? { medium: sanitizeText(body.medium, 50) } : {}),
        ...(body.campaign ? { campaign: sanitizeText(body.campaign, 50) } : {}),
        ...(cleanReferrer ? { referrer: cleanReferrer.slice(0, 500) } : {}),
        device: body.device ? String(body.device).slice(0, 30) : (isMobile ? "mobile" : "desktop"),
        ...(body.browser ? { browser: sanitizeText(body.browser, 50) } : {}),
        ...(body.sessionId ? { sessionId: sanitizeText(body.sessionId, 64) } : {}),
        clientIp,
      });

      return json({ success: true, live: res.liveActiveCount });
    }

    // --------------------------------------------------------------------------
    // 8.5. E-COMMERCE MERCHANDISE SHOP APIS
    // --------------------------------------------------------------------------
    // GET /api/shop/products
    if (pathname === "/api/shop/products" && request.method === "GET") {
      const products = await getShopProducts();
      return json({ success: true, products });
    }

    // GET /api/shop/reviews
    if (pathname === "/api/shop/reviews" && request.method === "GET") {
      const productId = url.searchParams.get("productId") || undefined;
      const reviews = await getShopReviews(productId);
      return json({ success: true, reviews });
    }

    // GET /api/shop/reviews/can-review (Check if user can review this product)
    if (pathname === "/api/shop/reviews/can-review" && request.method === "GET") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ canReview: false, reason: "Please log in to submit a review." });
      }
      const payload = verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return json({ canReview: false, reason: "Please log in to submit a review." });
      }
      const productId = url.searchParams.get("productId") || "";
      if (!productId) {
        return json({ canReview: false, reason: "Product ID is required." });
      }
      const checkRes = await canUserReviewProduct(payload.userId, productId);
      return json(checkRes);
    }

    // GET /api/shop/orders/track
    if (pathname === "/api/shop/orders/track" && request.method === "GET") {
      const rate = checkRateLimit(`shop_track:${clientIp}`, { windowMs: 60 * 1000, max: 30 });
      if (!rate.allowed) {
        return json({ error: `Too many tracking requests. Please wait ${rate.resetInSeconds}s.` }, 429);
      }
      const orderNumber = url.searchParams.get("orderNumber") || url.searchParams.get("id") || "";
      if (!orderNumber) {
        return json({ error: "Order number or ID is required" }, 400);
      }
      const order = await getShopOrderByIdOrNumber(orderNumber);
      if (!order) {
        return json({ error: "Order not found. Check your order number and try again." }, 404);
      }

      const token = extractBearerToken(request);
      const auth = token ? verifyAccessToken(token) : null;
      const isAuthorizedViewer =
        Boolean(auth?.userId && (auth.userId === order.userId || auth.role === "SUPER_ADMIN"));

      const safeOrder = isAuthorizedViewer
        ? order
        : {
            ...order,
            customerPhone: maskPhone(order.customerPhone),
            customerEmail: undefined,
            shippingAddress: order.shippingAddress
              ? {
                  fullName: order.shippingAddress.fullName,
                  city: order.shippingAddress.city,
                  state: order.shippingAddress.state,
                  pincode: order.shippingAddress.pincode,
                }
              : undefined,
          };

      return json({ success: true, order: safeOrder });
    }

    // POST /api/shop/orders (Requires Login/Registration)
    if (pathname === "/api/shop/orders" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (!token) {
        return json(
          {
            error: "Authentication required. Please login or register before placing your order.",
            code: "AUTH_REQUIRED",
          },
          401
        );
      }
      const payload = verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return json(
          {
            error: "Invalid or expired session. Please log in again.",
            code: "AUTH_REQUIRED",
          },
          401
        );
      }

      const rate = checkRateLimit(`shop_order:${payload.userId}:${clientIp}`, { windowMs: 60 * 1000, max: 15 });
      if (!rate.allowed) {
        return json({ error: `Too many order requests. Please wait ${rate.resetInSeconds}s.` }, 429);
      }

      const body = await request.json().catch(() => ({}));
      const isUpi = body.paymentMode === "UPI";
      const orderRes = await createShopOrder({
        userId: payload.userId,
        customerName: sanitizeText(body.customerName || payload.fullName || "", 100),
        customerPhone: sanitizePhone(body.customerPhone || payload.phone || "") || String(body.customerPhone || payload.phone || ""),
        customerEmail: sanitizeEmail(payload.email || body.customerEmail || "") || undefined,
        shippingAddress: {
          fullName: sanitizeText(body.shippingAddress?.fullName || body.customerName || "", 100),
          phone: sanitizePhone(body.shippingAddress?.phone || body.customerPhone || "") || String(body.shippingAddress?.phone || body.customerPhone || ""),
          street: sanitizeText(body.shippingAddress?.street || "", 250),
          city: sanitizeText(body.shippingAddress?.city || "", 100),
          state: sanitizeText(body.shippingAddress?.state || "", 100),
          pincode: sanitizeText(body.shippingAddress?.pincode || "", 20),
          landmark: body.shippingAddress?.landmark
            ? sanitizeText(body.shippingAddress.landmark, 150)
            : undefined,
        },
        items: Array.isArray(body.items) ? body.items : [],
        paymentMode: isUpi ? "UPI" : "COD",
        upiUtr: body.upiUtr ? sanitizeText(body.upiUtr, 50) : undefined,
        notes: body.notes ? sanitizeText(body.notes, 500) : undefined,
      });

      if (!orderRes.success) {
        return json({ error: orderRes.error || "Failed to place order" }, 400);
      }

      return json({
        success: true,
        message: isUpi
          ? "Order placed successfully! Kotak UPI payment reference submitted."
          : "Order placed successfully! Cash on Delivery confirmed.",
        order: orderRes.order,
      });
    }

    // GET /api/shop/orders/my (Customer orders)
    if (pathname === "/api/shop/orders/my" && request.method === "GET") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Unauthorized", code: "AUTH_REQUIRED" }, 401);
      }
      const payload = verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return json({ error: "Unauthorized", code: "AUTH_REQUIRED" }, 401);
      }

      const orders = await getShopOrders(payload.userId);
      return json({ success: true, orders });
    }

    // POST /api/shop/reviews (Customer review submission)
    if (pathname === "/api/shop/reviews" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Please log in to submit a review.", code: "AUTH_REQUIRED" }, 401);
      }
      const payload = verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return json({ error: "Please log in to submit a review.", code: "AUTH_REQUIRED" }, 401);
      }

      const body = await request.json().catch(() => ({}));
      if (!body.productId || !body.comment) {
        return json({ error: "Product ID and comment are required." }, 400);
      }

      const reviewRes = await createShopReview({
        productId: String(body.productId),
        orderId: body.orderId ? String(body.orderId) : undefined,
        userId: payload.userId,
        userName: sanitizeText(payload.fullName || body.userName || "Customer", 80),
        rating: Number(body.rating) || 5,
        title: body.title ? sanitizeText(body.title, 120) : undefined,
        comment: sanitizeText(body.comment, 1000),
      });

      if (!reviewRes.success) {
        return json({ error: reviewRes.error || "Failed to submit review" }, 400);
      }

      return json({
        success: true,
        message: "Thank you! Your verified review has been published.",
        review: reviewRes.review,
      });
    }

    // --------------------------------------------------------------------------
    // 8.6. KOTAK MAHINDRA BANK DYNAMIC UPI PAYMENT GATEWAY & WEBHOOK APIS
    // --------------------------------------------------------------------------
    // POST /api/shop/payments/create-session
    if (pathname === "/api/shop/payments/create-session" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Authentication required", code: "AUTH_REQUIRED" }, 401);
      }
      const payload = verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return json({ error: "Invalid session", code: "AUTH_REQUIRED" }, 401);
      }

      const body = await request.json().catch(() => ({}));
      const amount = Number(body.amount);
      if (!amount || amount <= 0) {
        return json({ error: "Valid amount is required" }, 400);
      }

      const session = await createShopPaymentSession({
        userId: payload.userId,
        customerName: sanitizeText(body.customerName || payload.fullName || "Customer", 100),
        customerPhone: sanitizePhone(body.customerPhone || payload.phone || "") || String(body.customerPhone || ""),
        amount,
        orderNumber: body.orderNumber ? sanitizeText(body.orderNumber, 50) : undefined,
        orderId: body.orderId ? sanitizeText(body.orderId, 50) : undefined,
      });

      return json({ success: true, session });
    }

    // GET /api/shop/payments/status?sessionId=...
    if (pathname === "/api/shop/payments/status" && request.method === "GET") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Authentication required", code: "AUTH_REQUIRED" }, 401);
      }
      const payload = verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return json({ error: "Invalid session", code: "AUTH_REQUIRED" }, 401);
      }

      const sessionId = url.searchParams.get("sessionId");
      if (!sessionId) {
        return json({ error: "Session ID is required" }, 400);
      }
      const session = await getShopPaymentSessionById(sessionId);
      if (!session) {
        return json({ error: "Payment session not found or expired" }, 404);
      }
      if (session.userId !== payload.userId && payload.role !== "SUPER_ADMIN") {
        return json({ error: "You do not have permission to view this payment session.", code: "FORBIDDEN" }, 403);
      }
      return json({ success: true, status: session.status, session });
    }

    // POST /api/shop/payments/submit-utr (Instant manual UTR submission fallback)
    if (pathname === "/api/shop/payments/submit-utr" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Authentication required", code: "AUTH_REQUIRED" }, 401);
      }
      const payload = verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return json({ error: "Invalid session", code: "AUTH_REQUIRED" }, 401);
      }

      const rate = checkRateLimit(`submit_utr:${payload.userId}:${clientIp}`, { windowMs: 60 * 1000, max: 10 });
      if (!rate.allowed) {
        return json({ error: `Too many UTR attempts. Please wait ${rate.resetInSeconds}s.` }, 429);
      }

      const body = await request.json().catch(() => ({}));
      if (!body.sessionId || !body.utr) {
        return json({ error: "Session ID and 12-digit UTR are required" }, 400);
      }

      const existingSession = await getShopPaymentSessionById(String(body.sessionId));
      if (!existingSession) {
        return json({ error: "Payment session not found or expired" }, 404);
      }
      if (existingSession.userId !== payload.userId && payload.role !== "SUPER_ADMIN") {
        return json({ error: "Forbidden payment session access", code: "FORBIDDEN" }, 403);
      }

      const res = await verifyPaymentSessionUtr(String(body.sessionId), String(body.utr));
      if (!res.success) {
        return json({ error: res.error || "Failed to verify UTR" }, 400);
      }
      return json({
        success: true,
        message: "UPI UTR verified! Order payment confirmed.",
        session: res.session,
      });
    }

    // POST /api/shop/payments/bank-webhook (Kotak Bank Credit Email / Observer Webhook)
    if (pathname === "/api/shop/payments/bank-webhook" && request.method === "POST") {
      const expectedSecret = (process.env["BANK_WEBHOOK_SECRET"] || "").trim();
      const providedSecret =
        request.headers.get("x-webhook-secret")?.trim() ||
        extractBearerToken(request) ||
        "";

      if (!expectedSecret || providedSecret !== expectedSecret) {
        return json({ error: "Unauthorized webhook signature." }, 401);
      }

      const body = await request.json().catch(() => ({}));
      const res = await processBankCreditWebhook({
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        utr: body.utr ? String(body.utr) : undefined,
        text: body.text || body.body || body.subject || undefined,
        sender: body.sender || undefined,
      });
      return json(res);
    }

    // POST /api/shop/payments/phonepe-webhook (PhonePe Merchant Webhook Callback)
    if (pathname === "/api/shop/payments/phonepe-webhook" && request.method === "POST") {
      const xVerify = request.headers.get("x-verify") || "";
      const body = await request.json().catch(() => ({}));
      const base64Response = body.response || "";

      const res = await handlePhonePeWebhook({
        base64Response,
        xVerifyHeader: xVerify,
      });

      return json(res, res.success ? 200 : 400);
    }

    // --------------------------------------------------------------------------
    // 9. SUPER ADMIN SEED & PROTECTED APIS
    // --------------------------------------------------------------------------
    // POST /api/admin/seed (Bootstrap/seed Super Admin)
    if (pathname === "/api/admin/seed" && request.method === "POST") {
      const rate = checkRateLimit(`seed:${clientIp}`, AuthRateLimits.ADMIN_SEED);
      if (!rate.allowed) {
        return json({ error: `Too many requests. Please wait ${rate.resetInSeconds}s.` }, 429);
      }

      // Check if a super admin account already exists
      const existingSuperAdmin = await prisma.user.findFirst({
        where: { role: "SUPER_ADMIN" },
      });

      if (existingSuperAdmin) {
        const seedSecret = request.headers.get("x-seed-secret");
        const envSecret = process.env["ADMIN_SEED_SECRET"];

        // Block unauthenticated calls once Super Admin is initialized
        if (!envSecret || seedSecret !== envSecret) {
          return json(
            { error: "Super Admin account is already initialized. Seeding is locked." },
            403
          );
        }
      }

      const admin = await seedSuperAdmin();
      return json({ success: true, message: `Super admin ready: ${admin.email}` });
    }

    if (pathname.startsWith("/api/admin/")) {
      const token = extractBearerToken(request);
      if (!token) {
        return json({ error: "Unauthorized. Authentication token required." }, 401);
      }

      const payload = verifyAccessToken(token);
      if (!payload || payload.role !== "SUPER_ADMIN") {
        return json(
          { error: "Forbidden. Super Admin access privileges required." },
          403
        );
      }

      // GET /api/admin/users (Strictly verified platform users only, active / not in trash)
      if (pathname === "/api/admin/users" && request.method === "GET") {
        const users = await prisma.user.findMany({
          where: { isVerified: true, deletedAt: null },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            email: true,
            role: true,
            fullName: true,
            phone: true,
            isVerified: true,
            isBanned: true,
            banReason: true,
            createdAt: true,
            restaurants: {
              where: { deletedAt: null },
              select: { id: true, name: true, slug: true, isActive: true },
              take: 1,
            },
          },
        });
        return json({
          success: true,
          users: users.map((u) => ({
            id: u.id,
            email: u.email,
            role: u.role,
            fullName: u.fullName,
            phone: u.phone,
            isVerified: u.isVerified,
            isBanned: u.isBanned ?? false,
            banReason: u.banReason ?? null,
            createdAt: u.createdAt,
            restaurant: u.restaurants[0] || null,
          })),
        });
      }

      // GET /api/admin/pending-signups (Separate table for unverified / abandoned leads)
      if (pathname === "/api/admin/pending-signups" && request.method === "GET") {
        const pending = await pendingRegistrationStore.listAll();
        return json({
          success: true,
          pending: pending.map((p) => ({
            id: p.id,
            email: p.email,
            fullName: p.fullName || "Unverified Visitor",
            phone: p.phone,
            attempts: p.attempts,
            lastOtpSent: p.lastOtpSent,
            createdAt: p.createdAt,
          })),
        });
      }

      // POST /api/admin/pending-signups/delete
      if (pathname === "/api/admin/pending-signups/delete" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (body.email) {
          await pendingRegistrationStore.delete(body.email);
        }
        return json({ success: true, message: "Pending registration removed." });
      }

      // POST /api/admin/users/update-role
      if (pathname === "/api/admin/users/update-role" && request.method === "POST") {
        if (payload.email !== "scanoraofficial@gmail.com") {
          return json({ error: "Access Denied: Only the Master Platform Administrator can assign or modify administrative roles." }, 403);
        }

        const body = await request.json().catch(() => ({}));
        if (!body.userId || !body.role) {
          return json({ error: "User ID and target role required" }, 400);
        }
        if (body.role !== "SUPER_ADMIN" && body.role !== "RESTAURANT_OWNER") {
          return json({ error: "Invalid role specified" }, 400);
        }
        const target = await prisma.user.findUnique({ where: { id: body.userId } });
        if (!target) return json({ error: "User not found" }, 404);

        if (target.email === "scanoraofficial@gmail.com" && body.role !== "SUPER_ADMIN") {
          return json({ error: "Primary Platform Administrator cannot be demoted." }, 403);
        }

        const updated = await prisma.user.update({
          where: { id: body.userId },
          data: { role: body.role },
        });

        return json({ success: true, user: updated });
      }

      // POST /api/admin/users/delete (Soft delete -> Moves account & restaurant to Trash for 30 days)
      if (pathname === "/api/admin/users/delete" && request.method === "POST") {
        if (payload.email !== "scanoraofficial@gmail.com") {
          return json({ error: "Access Denied: Only the Master Platform Administrator can delete user accounts." }, 403);
        }

        const body = await request.json().catch(() => ({}));
        if (!body.userId) return json({ error: "User ID required" }, 400);

        const target = await prisma.user.findUnique({ where: { id: body.userId } });
        if (!target) return json({ error: "User not found" }, 404);

        if (target.email === "scanoraofficial@gmail.com") {
          return json({ error: "Primary Platform Administrator cannot be deleted." }, 403);
        }
        if (target.id === payload.userId) {
          return json({ error: "You cannot delete your own logged-in admin account." }, 403);
        }

        const now = new Date();
        // Move user & restaurant to Trash (Soft Delete)
        await prisma.user.update({
          where: { id: body.userId },
          data: { deletedAt: now },
        });
        await prisma.restaurant.updateMany({
          where: { ownerId: body.userId },
          data: { deletedAt: now, isActive: false },
        });
        await prisma.session.deleteMany({ where: { userId: body.userId } }).catch(() => {});
        userStore.invalidateEmailCache(target.email);

        return json({
          success: true,
          message: "User account and restaurant moved to Trash. It will be kept for 30 days before permanent deletion.",
        });
      }

      // POST /api/admin/users/ban (Suspend or Unsuspend User Account)
      if (pathname === "/api/admin/users/ban" && request.method === "POST") {
        if (payload.email !== "scanoraofficial@gmail.com" && payload.role !== "SUPER_ADMIN") {
          return json({ error: "Access Denied: Only Platform Administrators can suspend accounts." }, 403);
        }

        const body = await request.json().catch(() => ({}));
        if (!body.userId) return json({ error: "User ID required" }, 400);

        const target = await prisma.user.findUnique({ where: { id: body.userId } });
        if (!target) return json({ error: "User not found" }, 404);

        if (target.email === "scanoraofficial@gmail.com") {
          return json({ error: "Primary Platform Administrator cannot be suspended." }, 403);
        }

        const isBanned = body.isBanned !== undefined ? Boolean(body.isBanned) : true;
        const banReason = body.banReason?.trim() || "Your account has been suspended by Scanora Administration.";

        await prisma.user.update({
          where: { id: body.userId },
          data: {
            isBanned,
            banReason: isBanned ? banReason : null,
          },
        });

        if (isBanned) {
          await prisma.session.deleteMany({ where: { userId: body.userId } }).catch(() => {});
        }
        userStore.invalidateEmailCache(target.email);

        return json({
          success: true,
          message: isBanned ? "User account has been suspended." : "User account has been unsuspended.",
          isBanned,
          banReason: isBanned ? banReason : null,
        });
      }

      // POST /api/admin/users/update-phone (Super Admin direct phone update or removal without OTP)
      if (pathname === "/api/admin/users/update-phone" && request.method === "POST") {
        if (payload.email !== "scanoraofficial@gmail.com" && payload.role !== "SUPER_ADMIN") {
          return json({ error: "Access Denied: Only Platform Administrators can manage user phone numbers directly." }, 403);
        }

        const body = await request.json().catch(() => ({}));
        const targetUserId = body.userId;
        const targetEmail = body.email;

        if (!targetUserId && !targetEmail) {
          return json({ error: "User ID or User Email is required" }, 400);
        }

        const target = await prisma.user.findFirst({
          where: {
            OR: [
              ...(targetUserId ? [{ id: targetUserId }] : []),
              ...(targetEmail ? [{ email: targetEmail.toLowerCase().trim() }] : []),
            ],
            deletedAt: null,
          },
        });
        if (!target) return json({ error: "User not found" }, 404);

        const rawPhone = (body.phone ?? "").toString().trim();
        let formattedPhone: string | null = null;
        let tenDigits: string | null = null;

        if (rawPhone) {
          const parsed = parseAndValidateIndianMobile(rawPhone);
          if (!parsed.isValid) {
            return json({ error: parsed.error || "Please enter a valid 10-digit Indian mobile number." }, 400);
          }
          formattedPhone = parsed.formatted;
          tenDigits = parsed.mobile10;

          // Check if another active user already owns this phone
          const existing = await prisma.user.findFirst({
            where: {
              phone: formattedPhone,
              id: { not: target.id },
              deletedAt: null,
            },
          });
          if (existing) {
            return json({ error: `Phone number is already linked to another active user (${existing.email}).` }, 400);
          }
        }

        // Update user record
        const updatedUser = await prisma.user.update({
          where: { id: target.id },
          data: { phone: formattedPhone },
          select: { id: true, email: true, phone: true, fullName: true, role: true },
        });

        // Sync with restaurant(s) owned by this user
        await prisma.restaurant.updateMany({
          where: { ownerId: target.id },
          data: {
            phone: formattedPhone,
            whatsapp: tenDigits,
          },
        });

        userStore.invalidateEmailCache(target.email);

        return json({
          success: true,
          message: formattedPhone
            ? `Phone number successfully updated to ${formattedPhone} for ${target.email} (Admin bypass, no OTP required).`
            : `Phone number removed for ${target.email}.`,
          user: updatedUser,
        });
      }

      // GET /api/admin/trash (List soft-deleted accounts in 30-day recycle bin, auto-purges >30 days)
      if (pathname === "/api/admin/trash" && request.method === "GET") {
        // Auto-purge records older than 30 days
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        try {
          const expiredUsers = await prisma.user.findMany({
            where: { deletedAt: { lt: thirtyDaysAgo } },
            select: { id: true, email: true },
          });
          for (const exp of expiredUsers) {
            const rests = await prisma.restaurant.findMany({ where: { ownerId: exp.id } });
            for (const r of rests) {
              await prisma.restaurant.delete({ where: { id: r.id } }).catch(() => {});
            }
            await prisma.session.deleteMany({ where: { userId: exp.id } }).catch(() => {});
            await prisma.user.delete({ where: { id: exp.id } }).catch(() => {});
            userStore.invalidateEmailCache(exp.email);
          }
        } catch (e) {
          console.warn("[Trash Auto-Purge Exception]:", e);
        }

        const trashedUsers = await prisma.user.findMany({
          where: { deletedAt: { not: null } },
          orderBy: { deletedAt: "desc" },
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            role: true,
            deletedAt: true,
            restaurants: {
              select: { id: true, name: true, slug: true },
              take: 1,
            },
          },
        });

        const items = trashedUsers.map((u) => {
          const deletedTime = u.deletedAt ? new Date(u.deletedAt).getTime() : Date.now();
          const daysPassed = Math.floor((Date.now() - deletedTime) / (1000 * 60 * 60 * 24));
          const daysRemaining = Math.max(0, 30 - daysPassed);

          return {
            id: u.id,
            email: u.email,
            fullName: u.fullName,
            phone: u.phone,
            role: u.role,
            deletedAt: u.deletedAt,
            restaurant: u.restaurants[0] || null,
            daysRemaining,
            daysPassed,
          };
        });

        return json({ success: true, trash: items });
      }

      // POST /api/admin/trash/restore (Restore account & restaurant from Trash)
      if (pathname === "/api/admin/trash/restore" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.userId) return json({ error: "User ID required" }, 400);

        const target = await prisma.user.findUnique({ where: { id: body.userId } });
        if (!target) return json({ error: "User not found in database" }, 404);

        await prisma.user.update({
          where: { id: body.userId },
          data: { deletedAt: null },
        });
        await prisma.restaurant.updateMany({
          where: { ownerId: body.userId },
          data: { deletedAt: null, isActive: true },
        });
        userStore.invalidateEmailCache(target.email);

        return json({ success: true, message: "User account and restaurant restored successfully." });
      }

      // POST /api/admin/trash/purge (Immediate permanent hard delete)
      if (pathname === "/api/admin/trash/purge" && request.method === "POST") {
        if (payload.email !== "scanoraofficial@gmail.com") {
          return json({ error: "Access Denied: Only Master Admin can permanently purge records." }, 403);
        }

        const body = await request.json().catch(() => ({}));
        if (!body.userId) return json({ error: "User ID required" }, 400);

        const target = await prisma.user.findUnique({ where: { id: body.userId } });
        if (!target) return json({ error: "User not found" }, 404);

        if (target.email === "scanoraofficial@gmail.com") {
          return json({ error: "Primary Platform Administrator cannot be purged." }, 403);
        }

        const rests = await prisma.restaurant.findMany({ where: { ownerId: body.userId } });
        for (const r of rests) {
          await prisma.restaurant.delete({ where: { id: r.id } }).catch(() => {});
        }
        await prisma.session.deleteMany({ where: { userId: body.userId } }).catch(() => {});
        await prisma.user.delete({ where: { id: body.userId } });
        userStore.invalidateEmailCache(target.email);

        return json({ success: true, message: "User permanently purged from database." });
      }

      // POST /api/admin/restaurants/delete
      if (pathname === "/api/admin/restaurants/delete" && request.method === "POST") {
        const isMasterAdmin = payload.role === "SUPER_ADMIN" || payload.email?.toLowerCase().trim() === "scanoraofficial@gmail.com";
        if (!isMasterAdmin) {
          return json({ error: "Access Denied: Only the Master Platform Administrator can delete restaurants." }, 403);
        }

        const body = await request.json().catch(() => ({}));
        if (!body.id) return json({ error: "Restaurant ID required" }, 400);

        const target = await prisma.restaurant.findUnique({ where: { id: body.id } });
        if (!target) return json({ error: "Restaurant not found" }, 404);

        await prisma.restaurant.delete({ where: { id: body.id } });
        return json({ success: true, message: "Restaurant deleted successfully" });
      }

      // GET /api/admin/restaurants
      if (pathname === "/api/admin/restaurants" && request.method === "GET") {
        const rests = await getAllRestaurantsForAdmin();
        return json({
          success: true,
          restaurants: rests,
        });
      }

      // GET /api/admin/tickets
      if (pathname === "/api/admin/tickets" && request.method === "GET") {
        const tickets = await prisma.supportTicket.findMany({
          orderBy: { createdAt: "desc" },
        });
        return json({
          success: true,
          tickets: tickets.map((t) => ({
            id: t.id,
            restaurantName: t.restaurantName,
            restaurantSlug: t.restaurantName.toLowerCase().replace(/\s+/g, "-"),
            ownerEmail: t.ownerEmail,
            phone: t.ownerPhone || "+91 98765 00000",
            category: t.category,
            subject: t.subject,
            description: t.description,
            priority: t.priority,
            status: t.status,
            createdAt: t.createdAt.toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }),
            adminNote: t.adminNotes || "",
          })),
        });
      }

      // POST /api/admin/tickets/update
      if (pathname === "/api/admin/tickets/update" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.id) return json({ error: "Ticket ID required" }, 400);
        const updated = await prisma.supportTicket.update({
          where: { id: body.id },
          data: {
            ...(body.status ? { status: body.status } : {}),
            ...(body.adminNote !== undefined ? { adminNotes: body.adminNote } : {}),
          },
        });
        return json({ success: true, ticket: updated });
      }

      // GET /api/admin/feedbacks
      if (pathname === "/api/admin/feedbacks" && request.method === "GET") {
        let feedbacks: any[] = [];
        try {
          const setting = await prisma.platformSetting.findUnique({
            where: { key: "scanora_feedbacks" },
          });
          if (setting && Array.isArray(setting.value)) {
            feedbacks = setting.value;
          }
        } catch (err) {
          console.error("Error fetching feedbacks:", err);
        }

        // Calculate analytics
        const total = feedbacks.length;
        const sumRatings = feedbacks.reduce((acc, f) => acc + (Number(f.rating) || 5), 0);
        const avgRating = total > 0 ? (sumRatings / total).toFixed(1) : "5.0";
        const recommendCount = feedbacks.filter((f) => f.recommend !== false && f.wouldRecommend !== false).length;
        const recommendPercent = total > 0 ? Math.round((recommendCount / total) * 100) : 100;

        const normalizedFeedbacks = feedbacks.map((f: any) => ({
          ...f,
          rating: Number(f.rating) || 5,
          recommend: f.recommend !== undefined ? f.recommend : (f.wouldRecommend !== false),
          wouldRecommend: f.wouldRecommend !== undefined ? f.wouldRecommend : (f.recommend !== false),
        }));

        return json({
          success: true,
          feedbacks: normalizedFeedbacks,
          stats: {
            total,
            avgRating,
            averageRating: avgRating,
            recommendPercent,
            distribution: {
              5: feedbacks.filter((f) => Number(f.rating) === 5).length,
              4: feedbacks.filter((f) => Number(f.rating) === 4).length,
              3: feedbacks.filter((f) => Number(f.rating) === 3).length,
              2: feedbacks.filter((f) => Number(f.rating) === 2).length,
              1: feedbacks.filter((f) => Number(f.rating) === 1).length,
            },
          },
        });
      }

      // POST /api/admin/feedback/delete
      if (pathname === "/api/admin/feedback/delete" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.id) return json({ error: "Feedback ID required" }, 400);

        const setting = await prisma.platformSetting.findUnique({
          where: { key: "scanora_feedbacks" },
        });
        if (setting && Array.isArray(setting.value)) {
          const filtered = setting.value.filter((f: any) => f.id !== body.id);
          await prisma.platformSetting.update({
            where: { key: "scanora_feedbacks" },
            data: { value: filtered },
          });
        }

        // Clean up mirror ticket if one was created
        try {
          await prisma.supportTicket.deleteMany({
            where: { id: `TKT-${String(body.id).slice(-6)}` },
          });
        } catch {
          // ignore
        }

        return json({ success: true, message: "Feedback deleted successfully" });
      }

      // POST /api/admin/restaurant/toggle-status
      if (pathname === "/api/admin/restaurant/toggle-status" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.id) return json({ error: "Restaurant ID required" }, 400);
        const current = await prisma.restaurant.findUnique({ where: { id: body.id } });
        if (!current) return json({ error: "Restaurant not found" }, 404);
        const updated = await prisma.restaurant.update({
          where: { id: body.id },
          data: { isActive: !current.isActive },
        });
        return json({ success: true, status: updated.isActive ? "active" : "suspended" });
      }

      // POST /api/admin/settings
      if (pathname === "/api/admin/settings" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const settingsToUpdate = body.settings || body;
        const updated = await updatePlatformSettings(settingsToUpdate);
        return json({
          success: true,
          message: "Platform settings updated and persisted to PostgreSQL",
          settings: updated,
        });
      }

      // GET /api/admin/analytics
      if (pathname === "/api/admin/analytics" && request.method === "GET") {
        const periodParam = (url.searchParams.get("period") || "7d") as "today" | "7d" | "30d" | "all";
        const analytics = await getExecutiveAnalytics(periodParam);
        return json({
          success: true,
          analytics,
        });
      }

      // POST /api/admin/starter-presets
      if (pathname === "/api/admin/starter-presets" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!Array.isArray(body.presets)) {
          return json({ error: "presets array is required" }, 400);
        }
        await saveStarterPresets(body.presets, body.defaultPresetId);
        return json({ success: true, message: "Starter menu presets updated successfully" });
      }

      // GET /api/admin/shop/products
      if (pathname === "/api/admin/shop/products" && request.method === "GET") {
        const products = await getShopProducts();
        return json({ success: true, products });
      }

      // POST /api/admin/shop/products (Create / Update Product)
      if (pathname === "/api/admin/shop/products" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.name || body.price === undefined) {
          return json({ error: "Product name and price are required." }, 400);
        }
        const saved = await saveShopProduct(body);
        return json({ success: true, product: saved });
      }

      // DELETE /api/admin/shop/products
      if (pathname === "/api/admin/shop/products" && request.method === "DELETE") {
        const body = await request.json().catch(() => ({}));
        const id = body.id || url.searchParams.get("id");
        if (!id) return json({ error: "Product id is required" }, 400);
        await deleteShopProduct(id);
        return json({ success: true, message: "Product deleted" });
      }

      // GET /api/admin/shop/orders
      if (pathname === "/api/admin/shop/orders" && request.method === "GET") {
        const orders = await getShopOrders();
        return json({ success: true, orders });
      }

      // POST /api/admin/shop/orders/status
      if (pathname === "/api/admin/shop/orders/status" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.orderId || !body.status) {
          return json({ error: "Order ID and new status are required" }, 400);
        }
        const res = await updateShopOrderStatus(
          body.orderId,
          body.status,
          body.courierPartner,
          body.trackingNumber,
          body.paymentStatus
        );
        if (!res.success) {
          return json({ error: res.error || "Failed to update order status" }, 400);
        }
        return json({ success: true, order: res.order });
      }

      // GET /api/admin/shop/payments (Kotak UPI transactions audit log)
      if (pathname === "/api/admin/shop/payments" && request.method === "GET") {
        const payments = await getShopPaymentSessions();
        return json({ success: true, payments });
      }

      // POST /api/admin/shop/payments/status (Admin manual verification/approval)
      if (pathname === "/api/admin/shop/payments/status" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.sessionId || !body.status) {
          return json({ error: "Session ID and status are required" }, 400);
        }
        const res = await adminUpdatePaymentSession(
          String(body.sessionId),
          body.status,
          body.note ? String(body.note) : undefined
        );
        if (!res.success) {
          return json({ error: res.error || "Failed to update payment status" }, 400);
        }
        return json({ success: true, session: res.session });
      }

      // Default Admin Route
      return json({ success: true, message: "Admin API online" });
    }

    // Route not found in /api/*
    return json({ error: "API endpoint not found" }, 404);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[API Error]", message);
    const isDev = process.env["NODE_ENV"] !== "production";
    return json(
      {
        error: isDev ? (message || "Internal Server Error") : "An unexpected server error occurred. Please try again later.",
        ...(isDev ? { details: message } : {}),
      },
      500
    );
  }
}
