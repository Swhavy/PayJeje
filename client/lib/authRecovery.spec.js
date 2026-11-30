import { describe, it, expect } from "vitest";
import {
  isValidEmail,
  maskEmail,
  evaluatePasswordStrength,
  parseAuthActionParams,
  mapAuthActionError,
  isNetworkError,
} from "./authRecovery";
import {
  escapeHtml,
  getPasswordResetEmailHtml,
  getPasswordChangedEmailHtml,
  getPaywakaLogoAttachment,
  PAYWAKA_LOGO_CID,
} from "../../functions/emailTemplates.js";

describe("Account Recovery Utilities", () => {
  it("validates and masks email addresses cleanly", () => {
    expect(isValidEmail("ada@paywaka.com")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(maskEmail("adaobi@paywaka.com")).toBe("ad****@paywaka.com");
    expect(maskEmail("ab@paywaka.com")).toBe("a***@paywaka.com");
  });

  it("evaluates password strength and enforces PayWaka minimum policy", () => {
    const weak = evaluatePasswordStrength("12345");
    expect(weak.isValid).toBe(false);
    expect(weak.checks.minLength).toBe(false);

    const noNumber = evaluatePasswordStrength("OnlyLetters");
    expect(noNumber.isValid).toBe(false);
    expect(noNumber.checks.hasNumberOrSymbol).toBe(false);

    const valid = evaluatePasswordStrength("PayWaka2026!");
    expect(valid.isValid).toBe(true);
    expect(valid.score).toBe(4);
    expect(valid.label).toBe("Strong");
  });

  it("parses Firebase action & portal query parameters safely", () => {
    const parsed = parseAuthActionParams(
      "?mode=resetPassword&oobCode=ABC123&portal=merchant&email=ops%40store.com",
    );
    expect(parsed).toEqual({
      mode: "resetPassword",
      oobCode: "ABC123",
      portal: "merchant",
      email: "ops@store.com",
      continueUrl: "",
    });
  });

  it("maps expired, invalid, and network auth errors to branded recovery states", () => {
    const expired = mapAuthActionError({ code: "auth/expired-action-code" });
    expect(expired.canRequestNewLink).toBe(true);
    expect(expired.title).toContain("Expired");

    const invalid = mapAuthActionError({ code: "auth/invalid-action-code" });
    expect(invalid.canRequestNewLink).toBe(true);

    const net = mapAuthActionError({ code: "auth/network-request-failed" });
    expect(net.isNetwork).toBe(true);
    expect(isNetworkError({ code: "functions/unavailable" })).toBe(true);
  });
});

describe("Branded PayWaka Recovery Email Templates", () => {
  it("escapes unsafe HTML characters in user inputs", () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;",
    );
  });

  it("renders Obsidian Emerald password reset email with in-app CTA and Google note", () => {
    const html = getPasswordResetEmailHtml({
      displayName: "<Ada>",
      email: "ada@paywaka.com",
      resetUrl: "https://paywaka.com/auth/reset-password?oobCode=XYZ&mode=resetPassword",
      requestTime: "24 Nov 2026, 19:00",
      isGoogleOnly: true,
      portal: "merchant",
    });

    expect(html).toContain("#040806");
    expect(html).toContain("#10B981");
    expect(html).toContain(`cid:${PAYWAKA_LOGO_CID}`);
    expect(html).not.toContain("&#8358;");
    expect(html).toContain("&lt;Ada&gt;");
    expect(html).toContain("PayWaka Merchant Portal");
    expect(html).toContain("Google Sign-In Note");
    expect(html).toContain(
      "https://paywaka.com/auth/reset-password?oobCode=XYZ&amp;mode=resetPassword",
    );
  });

  it("renders branded password changed confirmation email", () => {
    const html = getPasswordChangedEmailHtml({
      displayName: "Chidi",
      email: "chidi@paywaka.com",
      eventTime: "24 Nov 2026, 19:05",
      loginUrl: "https://paywaka.com/auth/login",
    });

    expect(html).toContain("Your PayWaka Password Was Reset");
    expect(html).toContain(`cid:${PAYWAKA_LOGO_CID}`);
    expect(html).toContain("chidi@paywaka.com");
    expect(html).toContain("https://paywaka.com/auth/login");
    expect(html).toContain("2FA &amp; PIN Preserved");

    const logoAttachment = getPaywakaLogoAttachment();
    expect(logoAttachment.contentId).toBe(PAYWAKA_LOGO_CID);
    expect(logoAttachment.contentType).toBe("image/png");
    expect(Buffer.isBuffer(logoAttachment.content)).toBe(true);
    expect(logoAttachment.content.length).toBeGreaterThan(1000);
  });
});
