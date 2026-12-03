import { getKycTierSpec, normalizeKycTier } from "./kycTiers.js";

function toKoboInt(naira) {
  const num = Number(naira || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function toNairaAmount(kobo) {
  return Number((Number(kobo || 0) / 100).toFixed(2));
}

function formatNairaShort(naira) {
  return `₦${Number(naira || 0).toLocaleString("en-NG")}`;
}

/**
 * Creates the server-side CBN tier limit & restriction enforcement engine.
 * Designed with two-phase Firestore transactions so all `t.get(...)` reads
 * finish BEFORE any `t.set(...)` / `t.update(...)` mutations.
 */
export function createLimitsEngine({
  db,
  admin,
  HttpsError,
  getLagosDateParts,
  logger = console,
}) {
  function assertUserActiveAndUnlocked(userData = {}, { checkWithdrawalsLocked = true } = {}) {
    const statusLower = String(userData?.status || "").trim().toLowerCase();
    if (statusLower === "suspended" || statusLower === "closed") {
      throw new HttpsError(
        "permission-denied",
        statusLower === "closed"
          ? "This PayWaka account is closed and cannot perform transactions."
          : "Your account is currently suspended. Please contact support@paywakaapp.com.",
        { code: "RESTRICTED" },
      );
    }

    if (checkWithdrawalsLocked && userData?.withdrawalsLocked === true) {
      throw new HttpsError(
        "permission-denied",
        "Outgoing transactions are temporarily locked for your account's security. Please contact support@paywakaapp.com.",
        { code: "RESTRICTED" },
      );
    }
  }

  /**
   * Phase 1 (reads only): call inside `db.runTransaction` BEFORE any `t.set`/`t.update`.
   */
  async function readLimitContextTx(t, { uid, dateKey = null }) {
    const resolvedDateKey = dateKey || getLagosDateParts(new Date()).dateKey;
    const settingsRef = db.collection("system_settings").doc("kyc_tiers");
    const dailyRef = db
      .collection("users")
      .doc(uid)
      .collection("daily_totals")
      .doc(resolvedDateKey);

    const [settingsSnap, dailySnap] = await Promise.all([
      t.get(settingsRef),
      t.get(dailyRef),
    ]);

    return {
      dateKey: resolvedDateKey,
      settingsData: settingsSnap.exists ? settingsSnap.data() || {} : {},
      dailyRef,
      dailyData: dailySnap.exists ? dailySnap.data() || {} : {},
    };
  }

  /**
   * Phase 2 (validate + record daily outflow): checks restriction, KYC Tier >= 1,
   * single transaction limit, and cumulative daily limit, then writes `daily_totals/{dateKey}`.
   */
  function assertAndRecordOutgoingLimitTx(
    t,
    { uid, userData = {}, amountKobo, txType = "OUTFLOW", limitCtx, now = null },
  ) {
    assertUserActiveAndUnlocked(userData, { checkWithdrawalsLocked: true });

    const tier = normalizeKycTier(userData?.kycTier);
    if (tier < 1) {
      throw new HttpsError(
        "failed-precondition",
        "Complete Tier 1 BVN verification before withdrawing, sending P2P transfers, or paying bills.",
        { code: "KYC_REQUIRED", tier: 0, txType },
      );
    }

    const cleanAmountKobo = Math.round(Number(amountKobo || 0));
    if (!Number.isFinite(cleanAmountKobo) || cleanAmountKobo <= 0) {
      throw new HttpsError("invalid-argument", "Transaction amount must be greater than zero.");
    }

    const spec = getKycTierSpec(tier, limitCtx?.settingsData || {});
    if (cleanAmountKobo > spec.singleLimitKobo) {
      throw new HttpsError(
        "failed-precondition",
        `${spec.label} single transaction limit is ${formatNairaShort(spec.singleLimitNaira)}. Please lower the amount or upgrade your KYC tier.`,
        {
          code: "LIMIT_SINGLE",
          tier,
          txType,
          singleLimitNaira: spec.singleLimitNaira,
          singleLimitKobo: spec.singleLimitKobo,
        },
      );
    }

    const existingOutflowKobo = Number(
      limitCtx?.dailyData?.outflowKobo !== undefined
        ? limitCtx.dailyData.outflowKobo
        : toKoboInt(limitCtx?.dailyData?.outflowNaira || 0),
    );
    const nextOutflowKobo = existingOutflowKobo + cleanAmountKobo;
    const remainingTodayKobo = Math.max(0, spec.dailyLimitKobo - existingOutflowKobo);

    if (nextOutflowKobo > spec.dailyLimitKobo) {
      throw new HttpsError(
        "failed-precondition",
        `${spec.label} daily outflow limit (${formatNairaShort(spec.dailyLimitNaira)}) exceeded. Remaining today: ${formatNairaShort(toNairaAmount(remainingTodayKobo))}.`,
        {
          code: "LIMIT_DAILY",
          tier,
          txType,
          dailyLimitNaira: spec.dailyLimitNaira,
          dailyLimitKobo: spec.dailyLimitKobo,
          usedTodayKobo: existingOutflowKobo,
          remainingTodayNaira: toNairaAmount(remainingTodayKobo),
          remainingTodayKobo,
        },
      );
    }

    const prevCount = Number(limitCtx?.dailyData?.txCount || 0);
    const timestampVal = now || admin.firestore.FieldValue.serverTimestamp();

    t.set(
      limitCtx.dailyRef,
      {
        uid,
        dateKey: limitCtx.dateKey,
        outflowKobo: nextOutflowKobo,
        outflowNaira: toNairaAmount(nextOutflowKobo),
        txCount: prevCount + 1,
        lastTxType: txType,
        updatedAt: timestampVal,
      },
      { merge: true },
    );

    return {
      tier,
      dateKey: limitCtx.dateKey,
      recordedKobo: cleanAmountKobo,
      newOutflowKobo: nextOutflowKobo,
    };
  }

  /**
   * Validates internal wallet credits (`P2P_RECEIVE`, `CASHBACK_TO_WALLET`) against
   * KYC Tier >= 1 and tier `maxBalanceKobo` cap.
   */
  function assertInboundWalletCreditAllowed({
    userData = {},
    currentWalletKobo = 0,
    creditKobo = 0,
    settingsData = {},
    isRecipient = false,
  }) {
    assertUserActiveAndUnlocked(userData, { checkWithdrawalsLocked: !isRecipient });

    const tier = normalizeKycTier(userData?.kycTier);
    if (tier < 1) {
      throw new HttpsError(
        "failed-precondition",
        isRecipient
          ? "This recipient has not completed Tier 1 BVN verification yet and cannot receive P2P transfers."
          : "Complete Tier 1 BVN verification before moving cashback into your main wallet.",
        { code: "KYC_REQUIRED", tier: 0 },
      );
    }

    const spec = getKycTierSpec(tier, settingsData);
    if (spec.maxBalanceKobo !== null) {
      const projectedKobo = Math.round(Number(currentWalletKobo || 0)) + Math.round(Number(creditKobo || 0));
      if (projectedKobo > spec.maxBalanceKobo) {
        const headroomKobo = Math.max(0, spec.maxBalanceKobo - Math.round(Number(currentWalletKobo || 0)));
        throw new HttpsError(
          "failed-precondition",
          isRecipient
            ? `Transfer exceeds recipient's ${spec.label} maximum wallet balance (${formatNairaShort(spec.maxBalanceNaira)}). Available headroom: ${formatNairaShort(toNairaAmount(headroomKobo))}.`
            : `This transfer would exceed your ${spec.label} maximum wallet balance (${formatNairaShort(spec.maxBalanceNaira)}). Available headroom: ${formatNairaShort(toNairaAmount(headroomKobo))}.`,
          {
            code: "LIMIT_MAX_BALANCE",
            tier,
            maxBalanceNaira: spec.maxBalanceNaira,
            maxBalanceKobo: spec.maxBalanceKobo,
            headroomKobo,
          },
        );
      }
    }

    return { tier, spec };
  }

  /**
   * Atomically decrements `users/{uid}/daily_totals/{dateKey}` inside a failure/refund transaction.
   * Caller must read `dailySnap = await t.get(dailyRef)` BEFORE any transaction writes.
   */
  function applyDailyLimitRollbackTx(
    t,
    { uid, dailyRef, dailySnap, rollbackKobo = 0, now = null },
  ) {
    const cleanRollbackKobo = Math.max(0, Math.round(Number(rollbackKobo || 0)));
    if (!cleanRollbackKobo || !dailySnap?.exists) {
      return { rolledBackKobo: 0 };
    }

    const d = dailySnap.data() || {};
    const prevOutflowKobo = Number(
      d.outflowKobo !== undefined ? d.outflowKobo : toKoboInt(d.outflowNaira || 0),
    );
    const nextOutflowKobo = Math.max(0, prevOutflowKobo - cleanRollbackKobo);
    const prevCount = Number(d.txCount || 0);
    const nextCount = Math.max(0, prevCount - 1);
    const timestampVal = now || admin.firestore.FieldValue.serverTimestamp();

    t.set(
      dailyRef,
      {
        uid,
        outflowKobo: nextOutflowKobo,
        outflowNaira: toNairaAmount(nextOutflowKobo),
        txCount: nextCount,
        updatedAt: timestampVal,
      },
      { merge: true },
    );

    logger?.info?.(
      `[LimitsEngine] Rolled back ₦${toNairaAmount(cleanRollbackKobo)} daily limit for ${uid} (${dailyRef.id})`,
    );

    return {
      rolledBackKobo: prevOutflowKobo - nextOutflowKobo,
      newOutflowKobo: nextOutflowKobo,
    };
  }

  return {
    assertUserActiveAndUnlocked,
    readLimitContextTx,
    assertAndRecordOutgoingLimitTx,
    assertInboundWalletCreditAllowed,
    applyDailyLimitRollbackTx,
  };
}
