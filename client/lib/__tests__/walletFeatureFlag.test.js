import { describe, expect, it } from "vitest";
import { isWalletEnabledFromDoc } from "@/components/hooks/useWalletFeatureFlag";
import { formatCompanyLegalLine } from "@/content/companyInfo";
import { getPadiFaqItems, getPadiQuickStarters } from "@/lib/padiConfig";

describe("wallet feature flag parsing", () => {
  it("fails closed when system_settings/features is missing or non-boolean true", () => {
    expect(isWalletEnabledFromDoc(undefined)).toBe(false);
    expect(isWalletEnabledFromDoc(null)).toBe(false);
    expect(isWalletEnabledFromDoc({})).toBe(false);
    expect(isWalletEnabledFromDoc({ walletEnabled: false })).toBe(false);
    expect(isWalletEnabledFromDoc({ walletEnabled: "true" })).toBe(false);
    expect(isWalletEnabledFromDoc({ walletEnabled: 1 })).toBe(false);
  });

  it("returns true only when walletEnabled === true", () => {
    expect(isWalletEnabledFromDoc({ walletEnabled: true })).toBe(true);
  });
});

describe("phase 2 legal & Padi coming-soon helpers", () => {
  it("omits unissued RC number and address placeholders from legal line", () => {
    const line = formatCompanyLegalLine();
    expect(line).toBe("PayWaka Technologies Ltd (registration in progress)");
    expect(line).not.toContain("[");
    expect(line).not.toContain("RC ");
  });

  it("returns Meal Voucher / coming-soon Padi FAQs and starters when wallets are disabled", () => {
    const starters = getPadiQuickStarters(false);
    expect(starters.some((s) => s.label.toLowerCase().includes("meal voucher"))).toBe(true);
    expect(starters.some((s) => s.category === "vtu_not_delivered")).toBe(false);

    const faqs = getPadiFaqItems(false);
    const walletFaq = faqs.find((f) => f.id === "wallet_funding");
    expect(walletFaq?.answer.toLowerCase()).toContain("coming soon");
  });
});
