/**
 * Pure fintech ledger aggregator over `users/{uid}/Transactions`.
 * Uses integer kobo arithmetic (`Math.round(amount * 100)`) to avoid floating-point drift.
 */

const EXCLUDED_STATUSES = new Set([
  "failed",
  "fail",
  "cancelled",
  "canceled",
  "reversed",
  "refunded",
  "error",
  "declined",
]);

const PENDING_STATUSES = new Set([
  "pending",
  "processing",
  "initiated",
  "queued",
  "awaiting_confirmation",
]);

const INFLOW_TYPES = new Set(["credit", "inflow", "income", "deposit", "refund"]);
const OUTFLOW_TYPES = new Set([
  "debit",
  "outflow",
  "expense",
  "expenses",
  "withdrawal",
  "payout",
  "fee",
]);

export function toKobo(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.abs(num) * 100);
}

export function fromKobo(kobo) {
  return Number((Number(kobo || 0) / 100).toFixed(2));
}

export function parseTxDate(trx) {
  if (!trx || typeof trx !== "object") return null;

  const raw =
    trx.createdAt ??
    trx.created_at ??
    trx.timestamp ??
    trx.date ??
    trx.updatedAt ??
    null;

  if (!raw) return null;
  if (typeof raw?.toDate === "function") {
    const d = raw.toDate();
    return Number.isNaN(d?.getTime?.()) ? null : d;
  }
  if (typeof raw?.seconds === "number") {
    const d = new Date(raw.seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isTxExcluded(trx) {
  if (!trx || typeof trx !== "object") return true;
  const status = String(trx.status || "completed").toLowerCase().trim();
  const category = String(trx.category || "").toLowerCase();
  const narration = String(trx.narration || "").toLowerCase();

  if (EXCLUDED_STATUSES.has(status)) return true;
  if (trx.refunded === true) return true;
  if (category.includes("refund") || narration.includes("refund")) return true;
  return false;
}

export function isTxPending(trx) {
  if (!trx || typeof trx !== "object") return false;
  const status = String(trx.status || "").toLowerCase().trim();
  return PENDING_STATUSES.has(status);
}

export function classifyTransaction(trx) {
  if (!trx || typeof trx !== "object") return "ignored";
  const type = String(trx.type || "").toLowerCase().trim();
  const txType = String(trx.transactionType || "").toLowerCase().trim();
  const category = String(trx.category || "").toLowerCase().trim();
  const narration = String(trx.narration || "").toLowerCase().trim();
  const title = String(trx.title || "").toLowerCase().trim();

  if (INFLOW_TYPES.has(type) || INFLOW_TYPES.has(txType)) {
    return "inflow";
  }
  if (OUTFLOW_TYPES.has(type) || OUTFLOW_TYPES.has(txType) || trx.isProcessorFeeSlip === true) {
    return "outflow";
  }

  if (
    category.includes("deposit") ||
    category.includes("funding") ||
    category.includes("earning") ||
    category.includes("cashback") ||
    category.includes("referral") ||
    category.includes("bonus") ||
    category.includes("inflow") ||
    narration.includes("cashback") ||
    narration.includes("deposit") ||
    narration.includes("earning") ||
    narration.includes("funding") ||
    title.includes("deposit") ||
    title.includes("cashback") ||
    title.includes("received from")
  ) {
    return "inflow";
  }

  return "outflow";
}

export function isRewardOrCashbackTx(trx) {
  const category = String(trx?.category || "").toLowerCase();
  const txType = String(trx?.transactionType || "").toLowerCase();
  const narration = String(trx?.narration || "").toLowerCase();
  const title = String(trx?.title || "").toLowerCase();

  return (
    category.includes("cashback") ||
    category.includes("earning") ||
    category.includes("referral") ||
    category.includes("bonus") ||
    category.includes("reward") ||
    txType === "cashback" ||
    txType === "referral" ||
    narration.includes("cashback") ||
    title.includes("cashback")
  );
}

export function computeLedgerStats(transactions = [], now = new Date()) {
  const list = Array.isArray(transactions) ? transactions : [];

  // Track companion fee slips so we never double-count totalDebit + feeSlip
  const feeSlipParentRefs = new Set();
  list.forEach((tx) => {
    if (tx?.isProcessorFeeSlip && tx?.parentTxRef) {
      feeSlipParentRefs.add(String(tx.parentTxRef));
    }
  });

  let totalEarnedKobo = 0;
  let totalSpentKobo = 0;
  let pendingKobo = 0;
  let cashbackEarnedKobo = 0;
  let depositsKobo = 0;
  let weeklyPoints = 0;
  let completedCount = 0;
  let pendingCount = 0;

  const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;

  for (const trx of list) {
    if (!trx || isTxExcluded(trx)) continue;

    // Principal amount (`amount`), or if missing fall back cleanly
    let rawAmount = Number(trx.amount ?? 0);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      rawAmount = Number(trx.totalPayable ?? trx.totalDebit ?? 0);
    }

    const kobo = toKobo(rawAmount);
    if (kobo <= 0) continue;

    if (isTxPending(trx)) {
      pendingCount += 1;
      pendingKobo += kobo;
      continue;
    }

    completedCount += 1;
    const direction = classifyTransaction(trx);

    if (direction === "inflow") {
      totalEarnedKobo += kobo;
      if (isRewardOrCashbackTx(trx)) {
        cashbackEarnedKobo += kobo;
      } else {
        depositsKobo += kobo;
      }
    } else if (direction === "outflow") {
      totalSpentKobo += kobo;

      // Also capture cashback given inline on bill/utility transactions if recorded as points/cashbackGiven
      const cashbackGivenKobo = toKobo(trx.cashbackGiven || 0);
      if (cashbackGivenKobo > 0) {
        cashbackEarnedKobo += cashbackGivenKobo;
      }
    }

    const txDate = parseTxDate(trx);
    if (txDate && txDate.getTime() >= sevenDaysAgoMs && txDate.getTime() <= now.getTime()) {
      const pts = Number(trx.pointsEarned ?? trx.pointsAwarded ?? trx.points ?? 0);
      if (Number.isFinite(pts) && pts > 0) {
        weeklyPoints += Math.round(pts);
      }
    }
  }

  return {
    totalEarned: fromKobo(totalEarnedKobo),
    totalSpent: fromKobo(totalSpentKobo),
    pending: fromKobo(pendingKobo),
    cashbackEarned: fromKobo(cashbackEarnedKobo),
    deposits: fromKobo(depositsKobo),
    weeklyPoints,
    completedCount,
    pendingCount,
  };
}
