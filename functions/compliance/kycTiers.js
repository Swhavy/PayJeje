/**
 * Backend Single Source of Truth for PayWaka KYC Tiers & System Settings.
 * Must stay synchronized with `shared/kycTiers.js`.
 */

export const KYC_TIERS = Object.freeze({
  0: Object.freeze({
    tier: 0,
    label: "Tier 0 (Unverified)",
    shortLabel: "Unverified",
    singleLimitNaira: 0,
    singleLimitKobo: 0,
    dailyLimitNaira: 0,
    dailyLimitKobo: 0,
    maxBalanceNaira: 0,
    maxBalanceKobo: 0,
    canTransact: false,
    requirementsSummary: "Complete BVN verification to activate wallet",
  }),
  1: Object.freeze({
    tier: 1,
    label: "Tier 1",
    shortLabel: "Tier 1",
    singleLimitNaira: 50000,
    singleLimitKobo: 5000000,
    dailyLimitNaira: 300000,
    dailyLimitKobo: 30000000,
    maxBalanceNaira: 300000,
    maxBalanceKobo: 30000000,
    canTransact: true,
    requirementsSummary: "Verified BVN + Basic Bio",
  }),
  2: Object.freeze({
    tier: 2,
    label: "Tier 2",
    shortLabel: "Tier 2",
    singleLimitNaira: 200000,
    singleLimitKobo: 20000000,
    dailyLimitNaira: 500000,
    dailyLimitKobo: 50000000,
    maxBalanceNaira: 500000,
    maxBalanceKobo: 50000000,
    canTransact: true,
    requirementsSummary: "Tier 1 + NIN + Government ID + Verified Address",
  }),
  3: Object.freeze({
    tier: 3,
    label: "Tier 3",
    shortLabel: "Tier 3",
    singleLimitNaira: 5000000,
    singleLimitKobo: 500000000,
    dailyLimitNaira: 5000000,
    dailyLimitKobo: 500000000,
    maxBalanceNaira: null,
    maxBalanceKobo: null,
    canTransact: true,
    requirementsSummary: "Tier 2 + Utility Bill + Liveness Check",
  }),
});

export const PUBLIC_KYC_TIERS = [
  KYC_TIERS[0],
  KYC_TIERS[1],
  KYC_TIERS[2],
  KYC_TIERS[3],
].map((t) => ({ ...t }));

export const DEFAULT_MERCHANT_PAYOUT_CAP_NAIRA = 5000000;

export const DEFAULT_KYC_SYSTEM_SETTINGS = Object.freeze({
  kycEnabled: true,
  activeProvider: "flutterwave_bvn_consent",
  merchantPayoutCapNaira: DEFAULT_MERCHANT_PAYOUT_CAP_NAIRA,
});

/**
 * Strictly normalizes any stored `kycTier` value to integer 0, 1, 2, or 3.
 * Missing, null, undefined, or unrecognized values ALWAYS return 0.
 */
export function normalizeKycTier(raw) {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 3) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (/^[0-3]$/.test(trimmed)) {
      return Number(trimmed);
    }
    const match = /^tier\s*([0-3])(?:\b|\s|\()/.exec(trimmed);
    if (match) {
      return Number(match[1]);
    }
  }
  return 0;
}

/**
 * Returns the canonical limit specification for a tier, applying configurable
 * Tier 3 merchant payout cap when provided in `system_settings/kyc_tiers`.
 */
export function getKycTierSpec(rawTier, settings = {}) {
  const tier = normalizeKycTier(rawTier);
  const base = KYC_TIERS[tier] || KYC_TIERS[0];

  if (tier === 3) {
    const capNaira = Number(settings?.merchantPayoutCapNaira);
    if (Number.isFinite(capNaira) && capNaira > 0) {
      const cleanCapNaira = Math.round(capNaira);
      const cleanCapKobo = cleanCapNaira * 100;
      return {
        ...base,
        singleLimitNaira: cleanCapNaira,
        singleLimitKobo: cleanCapKobo,
        dailyLimitNaira: Math.max(base.dailyLimitNaira, cleanCapNaira),
        dailyLimitKobo: Math.max(base.dailyLimitKobo, cleanCapKobo),
      };
    }
  }

  return { ...base };
}

/**
 * Returns the canonical human-readable KYC tier label ("Tier 0 (Unverified)", "Tier 1", ...).
 */
export function getKycTierLabel(rawTier) {
  return KYC_TIERS[normalizeKycTier(rawTier)].label;
}

/**
 * Approved Tiered External NIP Bank Withdrawal Fee Schedule (in Naira):
 * - <= 0 or non-finite -> 0
 * - <= 5,000 NGN -> 10 NGN
 * - 5,001 - 50,000 NGN -> 25 NGN
 * - > 50,000 NGN -> 50 NGN
 */
export function calculateWithdrawalFeeNaira(amountNaira) {
  const num = Number(amountNaira);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (num <= 5000) return 10;
  if (num <= 50000) return 25;
  return 50;
}

/**
 * Returns authoritative Nigeria (Africa/Lagos, UTC+1) calendar date key (`YYYY-MM-DD`).
 */
export function getLagosDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Computes current wallet/daily limit consumption, remaining headroom, and near-cap warning flags.
 */
export function computeWalletLimitSummary({
  kycTier,
  walletBalanceNaira = 0,
  usedTodayKobo = 0,
  settings = {},
} = {}) {
  const spec = getKycTierSpec(kycTier, settings);
  const rawWallet = Number(walletBalanceNaira);
  const cleanWalletNaira = Number.isFinite(rawWallet) && rawWallet > 0 ? rawWallet : 0;
  const rawUsedKobo = Number(usedTodayKobo);
  const cleanUsedKobo =
    Number.isFinite(rawUsedKobo) && rawUsedKobo > 0 ? Math.round(rawUsedKobo) : 0;
  const usedTodayNaira = Number((cleanUsedKobo / 100).toFixed(2));
  const remainingTodayNaira = Math.max(
    0,
    Number((spec.dailyLimitNaira - usedTodayNaira).toFixed(2)),
  );
  const dailyUsedPercent =
    spec.dailyLimitNaira > 0
      ? Math.min(100, Math.round((usedTodayNaira / spec.dailyLimitNaira) * 100))
      : 0;

  let balanceHeadroomNaira = null;
  let balanceUsedPercent = 0;
  let isNearMaxBalance = false;
  let isAtMaxBalance = false;

  if (spec.maxBalanceNaira !== null) {
    balanceHeadroomNaira = Math.max(
      0,
      Number((spec.maxBalanceNaira - cleanWalletNaira).toFixed(2)),
    );
    if (spec.maxBalanceNaira > 0) {
      balanceUsedPercent = Math.min(
        100,
        Math.round((cleanWalletNaira / spec.maxBalanceNaira) * 100),
      );
      isNearMaxBalance = cleanWalletNaira >= 0.8 * spec.maxBalanceNaira;
      isAtMaxBalance = cleanWalletNaira >= spec.maxBalanceNaira;
    }
  }

  return {
    tier: spec.tier,
    label: spec.label,
    shortLabel: spec.shortLabel,
    canTransact: spec.canTransact,
    singleLimitNaira: spec.singleLimitNaira,
    dailyLimitNaira: spec.dailyLimitNaira,
    maxBalanceNaira: spec.maxBalanceNaira,
    usedTodayNaira,
    remainingTodayNaira,
    dailyUsedPercent,
    balanceHeadroomNaira,
    balanceUsedPercent,
    isNearMaxBalance,
    isAtMaxBalance,
  };
}

/**
 * Reads `system_settings/kyc_tiers`, seeding default configuration if absent
 * while preserving any existing `kycEnabled` or `merchantPayoutCapNaira` flags.
 */
export async function ensureKycSystemSettings(db, admin) {
  const ref = db.collection("system_settings").doc("kyc_tiers");
  const snap = await ref.get();
  if (snap.exists) {
    const data = snap.data() || {};
    return {
      kycEnabled: data.kycEnabled !== false,
      activeProvider: data.activeProvider || DEFAULT_KYC_SYSTEM_SETTINGS.activeProvider,
      merchantPayoutCapNaira: Number.isFinite(Number(data.merchantPayoutCapNaira))
        ? Number(data.merchantPayoutCapNaira)
        : DEFAULT_MERCHANT_PAYOUT_CAP_NAIRA,
      tiers: Array.isArray(data.tiers) && data.tiers.length === 4 ? data.tiers : PUBLIC_KYC_TIERS,
    };
  }

  const seeded = {
    kycEnabled: DEFAULT_KYC_SYSTEM_SETTINGS.kycEnabled,
    activeProvider: DEFAULT_KYC_SYSTEM_SETTINGS.activeProvider,
    merchantPayoutCapNaira: DEFAULT_MERCHANT_PAYOUT_CAP_NAIRA,
    tiers: PUBLIC_KYC_TIERS,
    updatedAt: admin?.firestore?.FieldValue?.serverTimestamp
      ? admin.firestore.FieldValue.serverTimestamp()
      : new Date().toISOString(),
  };

  await ref.set(seeded, { merge: true }).catch(() => {});
  return {
    kycEnabled: true,
    activeProvider: DEFAULT_KYC_SYSTEM_SETTINGS.activeProvider,
    merchantPayoutCapNaira: DEFAULT_MERCHANT_PAYOUT_CAP_NAIRA,
    tiers: PUBLIC_KYC_TIERS,
  };
}
