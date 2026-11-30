import { describe, expect, it } from "vitest";
import {
  ASSISTANT_NAME,
  FEEDBACK_PROMPT_COOLDOWN_MS,
  PADI_DISPUTE_CHIPS_BY_SERVICE,
  PADI_FAQ_ITEMS,
  PADI_WELCOME_GREETING,
  canShowAutoFeedbackPrompt,
  getPadiChipsForTransaction,
  normalizePadiServiceType,
  shouldShowAvatarForMessage,
  shouldShowPadiLauncher,
} from "../padiConfig";

describe("padiConfig launch scope, mascot rules & feedback cadence", () => {
  it("exports shared assistant constants", () => {
    expect(ASSISTANT_NAME).toBe("Padi");
    expect(PADI_WELCOME_GREETING).toBe(
      "How far! I'm Padi, your padi. Wetin happen?",
    );
  });

  it("excludes out-of-scope categories (gift cards, surveys, tasks, internet subscriptions)", () => {
    const keys = Object.keys(PADI_DISPUTE_CHIPS_BY_SERVICE);
    expect(keys).not.toContain("giftcard");
    expect(keys).not.toContain("gift_cards");
    expect(keys).not.toContain("surveys");
    expect(keys).not.toContain("tasks");
    expect(keys).not.toContain("internet");

    const allLabels = Object.values(PADI_DISPUTE_CHIPS_BY_SERVICE)
      .flat()
      .map((c) => c.label.toLowerCase());
    for (const label of allLabels) {
      expect(label).not.toContain("gift card");
      expect(label).not.toContain("survey");
    }
  });

  it("normalizes launch service types and maps voucher chips correctly", () => {
    expect(normalizePadiServiceType({ category: "MTN Data" })).toBe("data");
    expect(normalizePadiServiceType({ category: "Airtime Topup" })).toBe(
      "airtime",
    );
    expect(normalizePadiServiceType({ category: "IKEDC Electricity" })).toBe(
      "electricity",
    );
    expect(normalizePadiServiceType({ category: "DSTV Compact" })).toBe(
      "cable",
    );
    expect(normalizePadiServiceType({ category: "Wallet Funding" })).toBe(
      "deposit",
    );
    expect(normalizePadiServiceType({ category: "Withdrawal" })).toBe(
      "withdrawal",
    );

    const voucherChips = getPadiChipsForTransaction({
      serviceType: "voucher",
    }).map((c) => c.id);
    expect(voucherChips).toContain("voucher_not_honoured");
    expect(voucherChips).toContain("voucher_rejected");
    expect(voucherChips).toContain("voucher_double_redeemed");
  });

  it("shows 28px avatar only on the first message of each consecutive Padi group", () => {
    const thread = [
      { id: "1", sender: "user", text: "Hi" },
      { id: "2", sender: "padi", text: "First Padi message" },
      { id: "3", sender: "padi", text: "Consecutive Padi follow-up" },
      { id: "4", sender: "user", text: "Thanks" },
      { id: "5", sender: "padi", text: "New group Padi reply" },
    ];
    expect(shouldShowAvatarForMessage(thread, 0)).toBe(false);
    expect(shouldShowAvatarForMessage(thread, 1)).toBe(true);
    expect(shouldShowAvatarForMessage(thread, 2)).toBe(false);
    expect(shouldShowAvatarForMessage(thread, 3)).toBe(false);
    expect(shouldShowAvatarForMessage(thread, 4)).toBe(true);
  });

  it("hides launcher on payment confirmation, checkout and auth routes", () => {
    expect(shouldShowPadiLauncher("/dashboard")).toBe(true);
    expect(shouldShowPadiLauncher("/wallet")).toBe(true);
    expect(shouldShowPadiLauncher("/PaymentConfirmation")).toBe(false);
    expect(shouldShowPadiLauncher("/PaymentSuccesful")).toBe(false);
    expect(shouldShowPadiLauncher("/auth/login")).toBe(false);
  });

  it("enforces 7-day feedback cooldown and suppresses when user has an open dispute", () => {
    const now = Date.UTC(2026, 10, 25, 12, 0, 0);
    expect(
      canShowAutoFeedbackPrompt({
        lastFeedbackPromptAt: null,
        hasOpenDispute: false,
        nowMs: now,
      }),
    ).toBe(true);
    expect(
      canShowAutoFeedbackPrompt({
        lastFeedbackPromptAt: new Date(
          now - 2 * 24 * 60 * 60 * 1000,
        ).toISOString(),
        hasOpenDispute: false,
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      canShowAutoFeedbackPrompt({
        lastFeedbackPromptAt: new Date(
          now - FEEDBACK_PROMPT_COOLDOWN_MS,
        ).toISOString(),
        hasOpenDispute: false,
        nowMs: now,
      }),
    ).toBe(true);
    expect(
      canShowAutoFeedbackPrompt({
        lastFeedbackPromptAt: null,
        hasOpenDispute: true,
        nowMs: now,
      }),
    ).toBe(false);
  });

  it("provides public-only PayWaka FAQ dropdown items with zero sensitive internals", () => {
    expect(Array.isArray(PADI_FAQ_ITEMS)).toBe(true);
    expect(PADI_FAQ_ITEMS.length).toBeGreaterThanOrEqual(7);
    const ids = PADI_FAQ_ITEMS.map((item) => item.id);
    expect(ids).toContain("about_paywaka");
    expect(ids).toContain("rewards_streaks_referrals");
    expect(ids).toContain("security_faq");

    for (const item of PADI_FAQ_ITEMS) {
      expect(item.question.length).toBeGreaterThan(5);
      expect(item.answer.length).toBeGreaterThan(15);
      const combined = `${item.question} ${item.answer}`;
      expect(combined).not.toMatch(/FLWSECK|owed_refunds|admin_audit_logs|gift\s*card/i);
    }
  });
});
