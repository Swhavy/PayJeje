import {
  classifyTransaction,
  fromKobo,
  isTxExcluded,
  isTxPending,
  parseTxDate,
  toKobo,
} from "./ledgerStats";

/**
 * Formats a numeric percentage delta with at most ONE leading sign (+ / - / 0%).
 * Eliminates formatting bugs such as `++25%` or `+-10%`.
 */
export function formatSignedPercent(value, isIncrease = true) {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return "0%";
  const magnitude = Math.abs(num);
  const rounded = Number.isInteger(magnitude)
    ? String(magnitude)
    : magnitude.toFixed(1).replace(/\.0$/, "");
  const positive = num > 0 && isIncrease !== false;
  return `${positive ? "+" : "-"}${rounded}%`;
}

function getMonthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function normalizeOutflowCategory(trx) {
  const cat = String(trx?.category || "").toLowerCase();
  const txType = String(trx?.transactionType || "").toLowerCase();
  const title = String(trx?.title || trx?.narration || "").toLowerCase();
  const combined = `${cat} ${txType} ${title}`;

  if (combined.includes("data") || combined.includes("mb") || combined.includes("gb")) {
    return "Mobile Data";
  }
  if (combined.includes("airtime") || combined.includes("vtu") || combined.includes("recharge")) {
    return "Airtime";
  }
  if (
    combined.includes("electric") ||
    combined.includes("cable") ||
    combined.includes("tv") ||
    combined.includes("dstv") ||
    combined.includes("gotv") ||
    combined.includes("bet") ||
    combined.includes("bill") ||
    combined.includes("utility")
  ) {
    return "Bills & Utilities";
  }
  if (combined.includes("meal") || combined.includes("voucher") || combined.includes("food")) {
    return "Meal Deals";
  }
  if (combined.includes("gift")) {
    return "Gift Cards";
  }
  if (
    combined.includes("withdraw") ||
    combined.includes("transfer") ||
    combined.includes("p2p") ||
    combined.includes("payout") ||
    combined.includes("fee") ||
    trx?.isProcessorFeeSlip
  ) {
    return "Transfers & Payouts";
  }
  return "Other Spend";
}

function computeDeltaPercent(currentKobo, priorAvgKobo) {
  if (priorAvgKobo <= 0 && currentKobo <= 0) {
    return { change: 0, isIncrease: true };
  }
  if (priorAvgKobo <= 0 && currentKobo > 0) {
    return { change: 100, isIncrease: true };
  }
  const diffPct = Math.round(((currentKobo - priorAvgKobo) / priorAvgKobo) * 100);
  return {
    change: Math.abs(diffPct),
    isIncrease: diffPct >= 0,
  };
}

/**
 * Aggregates trailing 3 calendar months of transaction flow + performance deltas.
 */
export function computePaymentFlowInsights(
  transactions = [],
  {
    pointsChange = 0,
    pointsIncrease = true,
    refChange = 0,
    refIncrease = true,
    inflowChange = null,
    inflowIncrease = null,
  } = {},
  now = new Date(),
) {
  const list = Array.isArray(transactions) ? transactions : [];

  // Build trailing 3 calendar months in chronological order [M-2, M-1, M0]
  const months = [];
  const monthBuckets = new Map();

  for (let offset = 2; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = getMonthKey(d);
    const bucket = {
      key,
      label: d.toLocaleDateString("en-US", { month: "short" }),
      fullLabel: d.toLocaleDateString("en-US", { month: "short", year: "numeric" }),
      inflowKobo: 0,
      outflowKobo: 0,
      count: 0,
    };
    months.push(bucket);
    monthBuckets.set(key, bucket);
  }

  let totalInflowKobo = 0;
  let totalOutflowKobo = 0;
  let totalCount = 0;
  const categoryMap = new Map();

  for (const trx of list) {
    if (!trx || isTxExcluded(trx) || isTxPending(trx)) continue;
    const txDate = parseTxDate(trx);
    if (!txDate) continue;

    const bucket = monthBuckets.get(getMonthKey(txDate));
    if (!bucket) continue;

    let rawAmount = Number(trx.amount ?? 0);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      rawAmount = Number(trx.totalPayable ?? trx.totalDebit ?? 0);
    }
    const kobo = toKobo(rawAmount);
    if (kobo <= 0) continue;

    const direction = classifyTransaction(trx);
    bucket.count += 1;
    totalCount += 1;

    if (direction === "inflow") {
      bucket.inflowKobo += kobo;
      totalInflowKobo += kobo;
    } else if (direction === "outflow") {
      bucket.outflowKobo += kobo;
      totalOutflowKobo += kobo;

      const catLabel = normalizeOutflowCategory(trx);
      categoryMap.set(catLabel, (categoryMap.get(catLabel) || 0) + kobo);
    }
  }

  const normalizedMonths = months.map((m) => ({
    key: m.key,
    label: m.label,
    fullLabel: m.fullLabel,
    inflow: fromKobo(m.inflowKobo),
    outflow: fromKobo(m.outflowKobo),
    net: fromKobo(m.inflowKobo - m.outflowKobo),
    count: m.count,
  }));

  const categories = Array.from(categoryMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, kobo]) => ({
      name,
      amount: fromKobo(kobo),
      sharePct:
        totalOutflowKobo > 0
          ? Math.max(1, Math.round((kobo / totalOutflowKobo) * 100))
          : 0,
    }));

  // Compute current month vs prior 2-month average if external inflowChange not supplied
  const priorAvgInflowKobo = Math.round(
    (months[0].inflowKobo + months[1].inflowKobo) / 2,
  );
  const derivedInflowDelta = computeDeltaPercent(
    months[2].inflowKobo,
    priorAvgInflowKobo,
  );
  const resolvedInflowChange =
    inflowChange !== null && inflowChange !== undefined
      ? inflowChange
      : derivedInflowDelta.change;
  const resolvedInflowIncrease =
    inflowIncrease !== null && inflowIncrease !== undefined
      ? inflowIncrease
      : derivedInflowDelta.isIncrease;

  const totalInflow = fromKobo(totalInflowKobo);
  const totalOutflow = fromKobo(totalOutflowKobo);
  const netFlow = fromKobo(totalInflowKobo - totalOutflowKobo);
  const retentionPct =
    totalInflowKobo > 0
      ? Math.round(((totalInflowKobo - totalOutflowKobo) / totalInflowKobo) * 100)
      : null;

  const pointsText = formatSignedPercent(
    pointsIncrease === false ? -Math.abs(pointsChange) : pointsChange,
    pointsIncrease,
  );
  const inflowText = formatSignedPercent(
    resolvedInflowIncrease === false
      ? -Math.abs(resolvedInflowChange)
      : resolvedInflowChange,
    resolvedInflowIncrease,
  );
  const refText = formatSignedPercent(
    refIncrease === false ? -Math.abs(refChange) : refChange,
    refIncrease,
  );

  const highlights = [
    {
      id: "points",
      tone: "gold",
      label: "Points",
      badge: pointsText,
      isPositive: pointsIncrease !== false && Number(pointsChange) >= 0,
      text:
        Number(pointsChange) === 0
          ? "Points activity held steady over the last 3 months"
          : `Points ${pointsIncrease ? "grew" : "changed"} by ${pointsText} over the past 3 months`,
    },
    {
      id: "inflow",
      tone: "brand",
      label: "Inflow",
      badge: inflowText,
      isPositive: resolvedInflowIncrease !== false,
      text:
        Number(resolvedInflowChange) === 0
          ? "Monthly wallet inflow is steady over the last 3 months"
          : `Wallet inflow ${resolvedInflowIncrease ? "rose" : "dipped"} ${inflowText} vs. prior 3-month pace`,
    },
    {
      id: "referrals",
      tone: "neutral",
      label: "Referrals",
      badge: refText,
      isPositive: refIncrease !== false && Number(refChange) >= 0,
      text:
        Number(refChange) === 0
          ? "Invite friends to start building referral momentum"
          : `Referral growth shifted ${refText} over the past 3 months`,
    },
  ];

  const periodLabel =
    normalizedMonths.length === 3
      ? `${normalizedMonths[0].label} – ${normalizedMonths[2].label}`
      : "Last 3 Months";

  return {
    periodLabel,
    hasActivity: totalCount > 0 || totalInflowKobo > 0 || totalOutflowKobo > 0,
    transactionCount: totalCount,
    totalInflow,
    totalOutflow,
    netFlow,
    retentionPct,
    months: normalizedMonths,
    categories,
    highlights,
  };
}
