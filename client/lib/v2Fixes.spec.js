import { describe, it, expect, vi, afterEach } from "vitest";
import {
  encodeBase32,
  decodeBase32,
  generateTotpSecret,
  buildOtpAuthUri,
  generateTotpCode,
  verifyTotpCode,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  consumeRecoveryCode,
} from "../../functions/totpService.js";
import { REFERRAL_REWARD_POINTS, formatReferralPointsLabel } from "./rewardsConfig";
import { FEATURES } from "./featureFlags";
import { canShareReceiptFile, shareReceiptFileNatively, shareReceiptToSocial } from "./receiptUtils";
import { attemptNativeShare, buildDesktopAppShareUrls } from "./nativeShare";
import { markTotpVerified, isTotpVerifiedForSession, clearTotpSession } from "./totpSession";

describe("Server-side RFC 6238 TOTP Service", () => {
  it("encodes and decodes Base32 secrets accurately", () => {
    const raw = Buffer.from("PayWaka-Secret-Key-1");
    const b32 = encodeBase32(raw);
    expect(decodeBase32(b32).toString("utf8")).toBe("PayWaka-Secret-Key-1");
  });

  it("generates valid 6-digit RFC 6238 TOTP codes, verifies within window, and prevents replay", () => {
    const secret = generateTotpSecret(20);
    const nowMs = 1_700_000_000_000;
    const code = generateTotpCode(secret, nowMs);
    expect(code).toMatch(/^\d{6}$/);

    const uri = buildOtpAuthUri({ secret, accountLabel: "user@paywaka.com" });
    expect(uri).toContain("otpauth://totp/PayWaka:");
    expect(uri).toContain(`secret=${secret}`);

    const firstVerify = verifyTotpCode({ secretBase32: secret, token: code, timestampMs: nowMs });
    expect(firstVerify.valid).toBe(true);
    expect(typeof firstVerify.matchedStep).toBe("number");

    const replayVerify = verifyTotpCode({
      secretBase32: secret,
      token: code,
      timestampMs: nowMs,
      lastUsedStep: firstVerify.matchedStep,
    });
    expect(replayVerify.valid).toBe(false);
    expect(replayVerify.replayed).toBe(true);
  });

  it("encrypts and decrypts secrets cleanly with AES-256-GCM", () => {
    const secret = generateTotpSecret(20);
    const encrypted = encryptSecret(secret, "super-secret-pepper-key");
    expect(encrypted.split(":").length).toBe(3);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted, "super-secret-pepper-key")).toBe(secret);
  });

  it("generates 8 single-use recovery codes and marks used codes", () => {
    const { plainCodes, hashedCodes } = generateRecoveryCodes(8, "test-pepper");
    expect(plainCodes).toHaveLength(8);
    expect(hashedCodes).toHaveLength(8);

    const first = consumeRecoveryCode(plainCodes[0], hashedCodes, "test-pepper");
    expect(first.valid).toBe(true);

    const second = consumeRecoveryCode(plainCodes[0], first.updatedCodes, "test-pepper");
    expect(second.valid).toBe(false);
  });
  it("keeps verified session valid even if AuthProvider briefly holds older authTime after re-auth", () => {
    const store = new Map();
    const storageMock = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    vi.stubGlobal("window", {
      sessionStorage: storageMock,
      localStorage: storageMock,
    });

    markTotpVerified("uid_1", 2000, true);
    // Older token authTime still allowed (post-reauth token sync)
    expect(isTotpVerifiedForSession("uid_1", 1500)).toBe(true);
    // Exact authTime allowed
    expect(isTotpVerifiedForSession("uid_1", 2000)).toBe(true);
    // Strictly newer sign-in requires fresh 2FA verification
    expect(isTotpVerifiedForSession("uid_1", 2500)).toBe(false);

    clearTotpSession();
    expect(isTotpVerifiedForSession("uid_1", 2000)).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("Platform Consistency & Feature Flags", () => {
  it("standardizes referrals at strictly 20 PayWaka points", () => {
    expect(REFERRAL_REWARD_POINTS).toBe(20);
    expect(formatReferralPointsLabel(3)).toBe("60 pts");
  });

  it("keeps Gift Cards hidden behind feature flag", () => {
    expect(FEATURES.GIFT_CARDS).toBe(false);
  });
});

describe("Receipt File Sharing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("detects desktop OS focus handoff (handedOffToOs) vs silent browser drops", async () => {
    const file = new File(["pngbytes"], "PayWaka-Receipt-PWK123.png", { type: "image/png" });
    let capturedBlur = null;
    const shareMock = vi.fn().mockImplementation(async () => {
      if (capturedBlur) capturedBlur();
    });
    const canShareMock = vi.fn().mockReturnValue(true);

    vi.stubGlobal("navigator", {
      share: shareMock,
      canShare: canShareMock,
    });
    vi.stubGlobal("window", {
      addEventListener: (_evt, cb) => {
        capturedBlur = cb;
      },
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      hasFocus: () => false,
    });

    expect(canShareReceiptFile(file)).toBe(true);

    const res = await shareReceiptFileNatively({
      file,
      title: "Electricity Token",
      summary: "SHOULD NOT BE SENT",
    });

    expect(res.shared).toBe(true);
    expect(res.handedOffToOs).toBe(true);
    expect(res.confirmedByOs).toBe(false);
    expect(shareMock).toHaveBeenCalledTimes(1);
    const payload = shareMock.mock.calls[0][0];
    expect(payload).toEqual({ files: [file] });
    expect(payload.title).toBeUndefined();
    expect(payload.text).toBeUndefined();
    expect(payload.url).toBeUndefined();
    expect(canShareMock).toHaveBeenCalledWith({ files: [file] });
    expect(canShareReceiptFile(file)).toBe(true);

    // Silent drop when desktop resolves immediately and window keeps focus
    vi.stubGlobal("navigator", {
      share: vi.fn().mockResolvedValue(undefined),
      canShare: canShareMock,
    });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      hasFocus: () => true,
    });

    const silentRes = await shareReceiptFileNatively({
      file,
      title: "Electricity Token",
    });
    expect(silentRes).toEqual({ shared: false, silentFailure: true });
  });

  it("reports confirmedByOs when OS share sheet blocks for >= 350ms", async () => {
    const file = new File(["pdfbytes"], "PayWaka-Receipt-PWK555.pdf", { type: "application/pdf" });
    let nowCall = 0;
    vi.spyOn(Date, "now").mockImplementation(() => (nowCall++ === 0 ? 1000 : 1450));

    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);

    vi.stubGlobal("navigator", {
      share: shareMock,
      canShare: canShareMock,
    });

    const res = await shareReceiptFileNatively({
      file,
      title: "Transfer to Sammy Anyanechi",
      summary: "SHOULD NOT BE SENT",
    });

    expect(res.shared).toBe(true);
    expect(res.confirmedByOs).toBe(true);
    expect(res.method).toBe("native-file");
  });

  it("returns cancelled: true cleanly when user dismisses native share sheet (AbortError)", async () => {
    const file = new File(["pdfbytes"], "PayWaka-Receipt-PWK777.pdf", { type: "application/pdf" });
    const abortErr = Object.assign(new Error("Share canceled"), { name: "AbortError" });
    const shareMock = vi.fn().mockRejectedValue(abortErr);
    const canShareMock = vi.fn().mockReturnValue(true);

    vi.stubGlobal("navigator", {
      share: shareMock,
      canShare: canShareMock,
    });

    const res = await shareReceiptFileNatively({
      file,
      title: "Transfer",
    });

    expect(res).toEqual({ shared: false, cancelled: true });
  });

  it("classifies attemptNativeShare outcomes and builds native desktop protocol links only", async () => {
    // 1. Unsupported
    vi.stubGlobal("navigator", {});
    expect(await attemptNativeShare({ title: "A", text: "B" })).toEqual({ status: "unsupported" });

    // 2. Desktop protocol URLs (no web.whatsapp.com or https://t.me)
    const urls = buildDesktopAppShareUrls({
      title: "PayWaka Account Details",
      text: "Account Number: 1234567890",
    });
    expect(urls.whatsapp.startsWith("whatsapp://send?text=")).toBe(true);
    expect(urls.telegram.startsWith("tg://msg?text=")).toBe(true);
    expect(urls.mail.startsWith("mailto:?subject=")).toBe(true);
    expect(urls.whatsapp).not.toContain("https://");
    expect(urls.telegram).not.toContain("https://t.me");

    // 3. Silent drop on text share
    vi.stubGlobal("navigator", { share: vi.fn().mockResolvedValue(undefined) });
    vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn(), hasFocus: () => true });
    expect(await attemptNativeShare({ title: "A", text: "B" }, { focusTimeoutMs: 5 })).toEqual({
      status: "silent_drop",
    });
  });

  it("never falls back to text-only navigator.share when files are unsupported", async () => {
    const file = new File(["pdfbytes"], "PayWaka-Receipt-PWK999.pdf", { type: "application/pdf" });
    const blob = new Blob(["pdfbytes"], { type: "application/pdf" });
    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(false);

    vi.stubGlobal("navigator", {
      share: shareMock,
      canShare: canShareMock,
    });

    const mockAnchor = { click: vi.fn(), remove: vi.fn(), style: {} };
    vi.stubGlobal("document", {
      createElement: vi.fn(() => mockAnchor),
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
    });

    const createObjSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
    const revokeObjSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => { });

    const res = await shareReceiptToSocial({
      tx: { tx_ref: "PWK999" },
      format: "pdf",
      cachedAssets: {
        file,
        blob,
        filename: "PayWaka-Receipt-PWK999.pdf",
        title: "Test",
        summary: "Plain text summary",
      },
    });

    expect(shareMock).not.toHaveBeenCalled();
    expect(mockAnchor.click).toHaveBeenCalledTimes(1);
    expect(res.method).toBe("fallback-download");

    createObjSpy.mockRestore();
    revokeObjSpy.mockRestore();
  });
});
