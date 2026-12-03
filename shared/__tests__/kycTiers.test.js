import { describe, expect, it } from "vitest";
import {
  KYC_TIERS,
  calculateWithdrawalFeeNaira,
  computeWalletLimitSummary,
  getKycTierLabel,
  getKycTierSpec,
  getLagosDateKey,
  normalizeKycTier,
} from "../kycTiers";

describe("shared kycTiers single source of truth", () => {
  it("normalizes missing or unknown tiers strictly to 0", () => {
    expect(normalizeKycTier(undefined)).toBe(0);
    expect(normalizeKycTier(null)).toBe(0);
    expect(normalizeKycTier("")).toBe(0);
    expect(normalizeKycTier("unknown")).toBe(0);
    expect(normalizeKycTier(4)).toBe(0);
    expect(normalizeKycTier(-1)).toBe(0);

    expect(normalizeKycTier(1)).toBe(1);
    expect(normalizeKycTier("1")).toBe(1);
    expect(normalizeKycTier("Tier 2")).toBe(2);
    expect(normalizeKycTier("Tier 3")).toBe(3);
  });

  it("matches CBN Tier 0-3 Naira and integer kobo limits accurately", () => {
    expect(KYC_TIERS[0]).toMatchObject({
      tier: 0,
      singleLimitNaira: 0,
      dailyLimitNaira: 0,
      maxBalanceNaira: 0,
      canTransact: false,
    });
    expect(KYC_TIERS[1]).toMatchObject({
      tier: 1,
      singleLimitNaira: 50000,
      singleLimitKobo: 5000000,
      dailyLimitNaira: 300000,
      dailyLimitKobo: 30000000,
      maxBalanceNaira: 300000,
      maxBalanceKobo: 30000000,
      canTransact: true,
    });
    expect(KYC_TIERS[2]).toMatchObject({
      tier: 2,
      singleLimitNaira: 200000,
      dailyLimitNaira: 500000,
      maxBalanceNaira: 500000,
    });
    expect(KYC_TIERS[3]).toMatchObject({
      tier: 3,
      singleLimitNaira: 5000000,
      dailyLimitNaira: 5000000,
      maxBalanceNaira: null,
      maxBalanceKobo: null,
    });
  });

  it("applies custom merchantPayoutCapNaira to Tier 3 and preserves canonical labels", () => {
    const customTier3 = getKycTierSpec(3, { merchantPayoutCapNaira: 10000000 });
    expect(customTier3.singleLimitNaira).toBe(10000000);
    expect(customTier3.dailyLimitNaira).toBe(10000000);
    expect(getKycTierLabel(undefined)).toBe("Tier 0 (Unverified)");
    expect(getKycTierLabel(1)).toBe("Tier 1");
  });

  it("calculates tiered NIP withdrawal fees and Africa/Lagos date key accurately", () => {
    expect(calculateWithdrawalFeeNaira(0)).toBe(0);
    expect(calculateWithdrawalFeeNaira(-100)).toBe(0);
    expect(calculateWithdrawalFeeNaira(100)).toBe(10);
    expect(calculateWithdrawalFeeNaira(5000)).toBe(10);
    expect(calculateWithdrawalFeeNaira(5001)).toBe(25);
    expect(calculateWithdrawalFeeNaira(50000)).toBe(25);
    expect(calculateWithdrawalFeeNaira(50001)).toBe(50);

    // 23:30 UTC on 2026-11-30 is 00:30 WAT on 2026-12-01 in Africa/Lagos (UTC+1)
    expect(getLagosDateKey(new Date("2026-11-30T23:30:00Z"))).toBe("2026-12-01");
  });

  it("computes wallet limit summaries, near-cap flags, and Tier 3 uncapped balances", () => {
    const tier0 = computeWalletLimitSummary({ kycTier: 0, walletBalanceNaira: 5000 });
    expect(tier0).toMatchObject({
      tier: 0,
      canTransact: false,
      singleLimitNaira: 0,
      dailyLimitNaira: 0,
      maxBalanceNaira: 0,
      balanceHeadroomNaira: 0,
      isNearMaxBalance: false,
      isAtMaxBalance: false,
    });

    const tier1Normal = computeWalletLimitSummary({
      kycTier: 1,
      walletBalanceNaira: 100000,
      usedTodayKobo: 15000000, // ₦150,000
    });
    expect(tier1Normal).toMatchObject({
      tier: 1,
      usedTodayNaira: 150000,
      remainingTodayNaira: 150000,
      dailyUsedPercent: 50,
      balanceHeadroomNaira: 200000,
      balanceUsedPercent: 33,
      isNearMaxBalance: false,
      isAtMaxBalance: false,
    });

    const tier1NearCap = computeWalletLimitSummary({
      kycTier: 1,
      walletBalanceNaira: 240000, // exactly 80% of 300,000
    });
    expect(tier1NearCap).toMatchObject({
      balanceHeadroomNaira: 60000,
      balanceUsedPercent: 80,
      isNearMaxBalance: true,
      isAtMaxBalance: false,
    });

    const tier1AtCap = computeWalletLimitSummary({
      kycTier: 1,
      walletBalanceNaira: 310000,
    });
    expect(tier1AtCap).toMatchObject({
      balanceHeadroomNaira: 0,
      balanceUsedPercent: 100,
      isNearMaxBalance: true,
      isAtMaxBalance: true,
    });

    const tier2 = computeWalletLimitSummary({
      kycTier: 2,
      walletBalanceNaira: 400000, // 80% of 500,000
      usedTodayKobo: 10000000,
    });
    expect(tier2).toMatchObject({
      tier: 2,
      singleLimitNaira: 200000,
      dailyLimitNaira: 500000,
      maxBalanceNaira: 500000,
      remainingTodayNaira: 400000,
      balanceHeadroomNaira: 100000,
      isNearMaxBalance: true,
    });

    const tier3 = computeWalletLimitSummary({
      kycTier: 3,
      walletBalanceNaira: 12000000,
      usedTodayKobo: 250000000,
    });
    expect(tier3).toMatchObject({
      tier: 3,
      maxBalanceNaira: null,
      balanceHeadroomNaira: null,
      balanceUsedPercent: 0,
      isNearMaxBalance: false,
      isAtMaxBalance: false,
      remainingTodayNaira: 2500000,
    });
  });
});
