import { describe, it, expect, beforeEach } from "vitest";
import { otpStore } from "../server/auth/store";
import { hashOtp } from "../server/auth/security";
import { verifyUserOtp, resendUserOtp } from "../server/auth/service";
import {
  sendWhatsAppOtp,
  isAuthorizedTestPhone,
  PRIMARY_TEST_WHATSAPP_PHONE,
} from "../server/whatsapp/sender";

describe("Scanora OTP Security & Policy Verification Suite", () => {
  const testEmail = "policy-check@scanora.app";

  beforeEach(() => {
    // Fresh context for each test
  });

  it("POLICY 1: OTP expires strictly after 10 minutes and rejects verification", async () => {
    const rawOtp = "482910";
    const otpHash = await hashOtp(rawOtp);

    // Save an OTP that expired 1 second ago (simulating 10+ minutes passing)
    const expiredDate = new Date(Date.now() - 1000);
    await otpStore.saveOtp({
      email: testEmail,
      otpHash,
      type: "SIGNUP",
      expiresAt: expiredDate,
    });

    const result = await verifyUserOtp({
      email: testEmail,
      otp: rawOtp,
      type: "SIGNUP",
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toMatch(/expired|not requested/i);
  });

  it("POLICY 2: Valid OTP within 10 minutes passes verification", async () => {
    const rawOtp = "739182";
    const otpHash = await hashOtp(rawOtp);

    // 10 minutes in future
    const validUntil = new Date(Date.now() + 10 * 60 * 1000);
    await otpStore.saveOtp({
      email: testEmail,
      otpHash,
      type: "PASSWORD_RESET",
      expiresAt: validUntil,
    });

    const result = await verifyUserOtp({
      email: testEmail,
      otp: rawOtp,
      type: "PASSWORD_RESET",
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe(200);
    expect(result.data?.verified).toBe(true);
  });

  it("POLICY 3: Single-Use Protection — an already verified OTP cannot be reused", async () => {
    const rawOtp = "625104";
    const otpHash = await hashOtp(rawOtp);
    const validUntil = new Date(Date.now() + 10 * 60 * 1000);

    await otpStore.saveOtp({
      email: testEmail,
      otpHash,
      type: "PASSWORD_RESET",
      expiresAt: validUntil,
    });

    // First attempt: should succeed
    const firstAttempt = await verifyUserOtp({
      email: testEmail,
      otp: rawOtp,
      type: "PASSWORD_RESET",
    });
    expect(firstAttempt.success).toBe(true);

    // Second attempt with the SAME OTP: must be strictly rejected
    const secondAttempt = await verifyUserOtp({
      email: testEmail,
      otp: rawOtp,
      type: "PASSWORD_RESET",
    });
    expect(secondAttempt.success).toBe(false);
    expect(secondAttempt.error).toMatch(/expired|not requested/i);
  });

  it("POLICY 4: Max 5 failed attempts locks the OTP", async () => {
    const correctOtp = "998877";
    const wrongOtp = "000000";
    const otpHash = await hashOtp(correctOtp);
    const validUntil = new Date(Date.now() + 10 * 60 * 1000);

    const emailForLock = "lockout-test@scanora.app";
    await otpStore.saveOtp({
      email: emailForLock,
      otpHash,
      type: "PASSWORD_RESET",
      expiresAt: validUntil,
      maxAttempts: 5,
    });

    // Make 5 wrong attempts
    for (let i = 1; i <= 5; i++) {
      const res = await verifyUserOtp({
        email: emailForLock,
        otp: wrongOtp,
        type: "PASSWORD_RESET",
      });
      expect(res.success).toBe(false);
    }

    // Now even with the CORRECT OTP, it must be locked!
    const correctAfterLock = await verifyUserOtp({
      email: emailForLock,
      otp: correctOtp,
      type: "PASSWORD_RESET",
    });

    expect(correctAfterLock.success).toBe(false);
    expect(correctAfterLock.error).toMatch(/Too many failed verification attempts|Maximum verification attempts exceeded|locked/i);
  });

  it("POLICY 5: 60-Second Cooldown prevents OTP Resend spamming", async () => {
    const cooldownEmail = "cooldown-check@scanora.app";

    // 1st resend: allowed
    const r1 = await resendUserOtp({ email: cooldownEmail, type: "SIGNUP" });
    expect(r1.success).toBe(true);

    // Immediate 2nd resend: blocked by 60-second cooldown
    const r2 = await resendUserOtp({ email: cooldownEmail, type: "SIGNUP" });
    expect(r2.success).toBe(false);
    expect(r2.status).toBe(429);
    expect(r2.error).toMatch(/wait \d+ seconds/i);
  });

  it("POLICY 6: WhatsApp Safety Guard restricts real OTP dispatch to authorized test number", async () => {
    // 1. Primary owner test number is authorized
    expect(isAuthorizedTestPhone("9179878521")).toBe(true);
    expect(isAuthorizedTestPhone("+919179878521")).toBe(true);
    expect(isAuthorizedTestPhone("+91 91798-78521")).toBe(true);
    expect(PRIMARY_TEST_WHATSAPP_PHONE).toBe("9179878521");

    // 2. Random public numbers are strictly rejected from real dispatch
    expect(isAuthorizedTestPhone("9876543210")).toBe(false);
    expect(isAuthorizedTestPhone("+919811122233")).toBe(false);
    expect(isAuthorizedTestPhone("")).toBe(false);

    // 3. Automated test runs simulate dispatch safely without hitting internet
    const simRes = await sendWhatsAppOtp("9899999999", "123456", "SIGNUP");
    expect(simRes.success).toBe(true);
    expect(simRes.messageId).toContain("simulated");
  });
});
