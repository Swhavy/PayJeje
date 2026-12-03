import crypto from "node:crypto";

/**
 * Masks bank/virtual account numbers so only the last 4 digits remain.
 */
export function maskAccountNumber(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (s.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

/**
 * Masks personal or account holder names while keeping first initial per token.
 */
export function maskPersonName(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => (part.length <= 1 ? "*" : `${part[0]}***`))
    .join(" ");
}

/**
 * Recursively clones and redacts sensitive PII (BVN, NIN, DOB, full account numbers,
 * full names, emails, phones, secrets) before logging or writing to `webhook_debug`.
 */
export function redactWebhookPayload(value, keyHint = "") {
  if (value === null || value === undefined) return value;

  if (Array.isArray(value)) {
    return value.map((item) => redactWebhookPayload(item, keyHint));
  }

  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/bvn|nin|dob|date_?of_?birth|bvn_data|password|secret|pin|token/i.test(k)) {
        out[k] = "[REDACTED]";
      } else if (/account_?number|nuban|barter_?id|sender_account_number|virtual_account/i.test(k)) {
        out[k] = v ? maskAccountNumber(v) : v;
      } else if (/^(full_?name|fullname|first_?name|last_?name|account_?name|sender_?name|name|nameoncard)$/i.test(k)) {
        out[k] = v ? maskPersonName(v) : v;
      } else if (/email|phone|mobile/i.test(k)) {
        out[k] = v ? "[REDACTED_CONTACT]" : v;
      } else {
        out[k] = redactWebhookPayload(v, k);
      }
    }
    return out;
  }

  return value;
}

/**
 * Normalizes Flutterwave webhook event names across `payload.event` and `payload["event.type"]`.
 */
export function normalizeFlutterwaveEventType(payload) {
  return String(payload?.event || payload?.["event.type"] || "").trim();
}

/**
 * Detects Flutterwave PSA Wallet Funding webhook hook events.
 */
export function isPsaWalletFundingEvent(eventType) {
  const lower = String(eventType || "").trim().toLowerCase();
  return (
    lower === "payoutsubaccountwalletfunding" ||
    lower === "payout.subaccount.wallet.funding"
  );
}

/**
 * Preserves the legacy `transfer.completed` inbound PSA funding path until live deposits
 * confirm the exact production webhook schema.
 */
export function isLegacyInboundPsaTransfer(eventType, txData) {
  return (
    String(eventType || "").trim() === "transfer.completed" &&
    String(txData?.debit_currency || "").trim().toUpperCase() === "PSA" &&
    String(txData?.narration || "").trim().toUpperCase() === "WALLET FUNDING"
  );
}

/**
 * Extracts deposit fee metadata without ever deducting from `creditedAmount`.
 * For deposits >= ₦10,000, records `expectedPlatformCost = min(1.4% of amount, 2000) + 50`.
 */
export function extractDepositFeeMetadata({
  txData = {},
  verifyData = null,
  creditedAmount = 0,
}) {
  const pickNumeric = (...candidates) => {
    for (const raw of candidates) {
      if (raw !== undefined && raw !== null && raw !== "") {
        const n = Number(raw);
        if (Number.isFinite(n) && n >= 0) return n;
      }
    }
    return 0;
  };

  const amount = Number(creditedAmount || 0);
  const gatewayFee = pickNumeric(
    verifyData?.app_fee,
    verifyData?.fee,
    txData?.app_fee,
    txData?.fee,
  );
  const stampDuty = pickNumeric(
    verifyData?.stamp_duty,
    verifyData?.meta?.stamp_duty,
    txData?.stamp_duty,
    txData?.meta?.stamp_duty,
  );

  const expectedStampDuty = amount >= 10000 ? 50 : 0;
  const percentageFee = Math.min(amount * 0.014, 2000);
  const expectedPlatformCost = Number((percentageFee + expectedStampDuty).toFixed(2));

  return {
    gatewayFee,
    stampDuty,
    expectedStampDuty,
    expectedPlatformCost,
  };
}

/**
 * Builds a deterministic Firestore-safe idempotency key for `processed_webhooks/{id}`.
 */
export function buildWebhookIdempotencyKey(eventType, txData = {}, fallbackRef = "") {
  const cleanEvent = String(eventType || "unknown")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_");
  const rawIdentifier =
    txData?.id ??
    txData?.flw_ref ??
    txData?.reference ??
    txData?.tx_ref ??
    fallbackRef ??
    "";
  const cleanId = String(rawIdentifier).trim().replace(/[/\s]+/g, "_");
  if (!cleanId) {
    const hash = crypto
      .createHash("sha256")
      .update(JSON.stringify({ eventType, txData }))
      .digest("hex")
      .slice(0, 24);
    return `flw_${cleanEvent}_${hash}`;
  }
  return `flw_${cleanEvent}_${cleanId}`.slice(0, 180);
}

/**
 * Creates the Compliance Webhook & Atomic Withdrawal Reversal Service.
 */
export function createWebhookAndRefundService({
  db,
  admin,
  logger = console,
  toKobo,
  toNairaNumber,
  calculateExternalTransferFeeKobo,
  generatePaywakaRef,
  stripUndefined,
  writeUpperLevelTransaction,
  notifyUserSafe,
  getFlwSecretKey,
  limitsEngine = null,
  getLagosDateParts = null,
  fetchFn = fetch,
}) {
  /**
   * Stores a strictly redacted copy of every incoming webhook payload in `webhook_debug`
   * with a 30-day TTL (`expiresAt`). Never stores raw account numbers, names, BVN, NIN, or DOB.
   */
  async function recordRedactedWebhookDebug({
    payload,
    eventType,
    resolvedUid = null,
  }) {
    try {
      const expiresAt = admin.firestore.Timestamp.fromDate(
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      );
      await db.collection("webhook_debug").add({
        eventType: String(eventType || ""),
        rawEvent: payload?.event ?? null,
        rawEventType: payload?.["event.type"] ?? null,
        resolvedUserFound: Boolean(resolvedUid),
        payload: redactWebhookPayload(payload || {}),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        expiresAt,
      });
    } catch (err) {
      logger?.warn?.("[WebhookDebug] Skipped debug write:", err?.message || err);
    }
  }

  /**
   * Resolves the owning PayWaka user for inbound or outbound Flutterwave webhook events.
   */
  async function resolveWebhookUser({ txData = {}, incomingRef = "", isInbound = false }) {
    let userID = null;
    let transferRefMeta = null;

    if (isInbound) {
      const acctRef = String(
        txData.account_reference ||
        txData.meta?.account_reference ||
        txData.account?.account_reference ||
        "",
      ).trim();

      if (acctRef) {
        const refUserQuery = await db
          .collection("users")
          .where("accountReference", "==", acctRef)
          .limit(1)
          .get();
        if (!refUserQuery.empty) {
          userID = refUserQuery.docs[0].id;
        }
      }

      const acctNum =
        txData.account_number ||
        txData.account?.account_number ||
        txData.accountNumber ||
        txData.virtual_account_number;
      if (!userID && acctNum) {
        const cleanAcctNum = String(acctNum).trim();
        const psaSnap = await db.collection("psa_accounts").doc(cleanAcctNum).get();
        if (psaSnap.exists && psaSnap.data()?.uid) {
          userID = psaSnap.data().uid;
        } else {
          const [acctQuery, barterQuery, barterCamelQuery] = await Promise.all([
            db.collection("users").where("accountNumber", "==", cleanAcctNum).limit(1).get(),
            db.collection("users").where("barter_id", "==", cleanAcctNum).limit(1).get(),
            db.collection("users").where("barterID", "==", cleanAcctNum).limit(1).get(),
          ]);
          const hit = acctQuery.docs[0] || barterQuery.docs[0] || barterCamelQuery.docs[0];
          if (hit) {
            userID = hit.id;
          }
        }
      }

      const metaAccountId = txData.meta?.AccountId ?? txData.meta?.account_id ?? null;
      if (!userID && metaAccountId !== null && metaAccountId !== undefined && String(metaAccountId).trim()) {
        const cleanIdStr = String(metaAccountId).trim();
        const psaIdSnap = await db.collection("psa_accounts").doc(`flw_id_${cleanIdStr}`).get();
        if (psaIdSnap.exists && psaIdSnap.data()?.uid) {
          userID = psaIdSnap.data().uid;
        } else {
          const [strMatch, numMatch] = await Promise.all([
            db.collection("users").where("flw_psa_id", "==", cleanIdStr).limit(1).get(),
            Number.isFinite(Number(cleanIdStr))
              ? db.collection("users").where("flw_psa_id", "==", Number(cleanIdStr)).limit(1).get()
              : Promise.resolve({ empty: true, docs: [] }),
          ]);
          const hit = strMatch.docs[0] || numMatch.docs[0];
          if (hit) {
            userID = hit.id;
          }
        }
      }
    }

    if (!userID && incomingRef) {
      const refSnap = await db.collection("transfer_references").doc(incomingRef).get();
      if (refSnap.exists) {
        transferRefMeta = refSnap.data();
        userID = transferRefMeta.uid || transferRefMeta.senderUid || null;
      }

      if (!userID) {
        const upperSnap = await db.collection("Transactions").doc(incomingRef).get();
        if (upperSnap.exists) {
          const uData = upperSnap.data() || {};
          userID = uData.uid || uData.userId || uData.senderUid || null;
        }
      }

      if (!userID && incomingRef.includes("-")) {
        const parts = incomingRef.split("-");
        for (const candidate of [parts[1], parts[2]]) {
          if (candidate && !["WD", "P2P", "DEP", "FEE", "SWEEP"].includes(candidate)) {
            const checkUser = await db.collection("users").doc(candidate).get();
            if (checkUser.exists) {
              userID = candidate;
              break;
            }
          }
        }
      }
    }

    return { userID, transferRefMeta };
  }

  /**
   * Verifies an inbound deposit against the Flutterwave v3 API before crediting.
   */
  async function verifyInboundDepositWithFlutterwave({
    txData = {},
    eventType = "",
    userData = {},
    customFetch = null,
  }) {
    const activeFetch = customFetch || fetchFn;
    const fallbackAmount = Number(
      txData.amount || txData.charged_amount || txData.settlement_amount || 0,
    );

    if (process.env.FUNCTIONS_EMULATOR === "true" && !customFetch) {
      return {
        verified: true,
        verifiedAmount: fallbackAmount,
        verifyData: null,
        skippedInEmulator: true,
      };
    }

    const secretKey = typeof getFlwSecretKey === "function" ? getFlwSecretKey() : "";
    let lastTransientError = false;

    if (txData.id) {
      try {
        const verifyRes = await activeFetch(
          `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(txData.id)}/verify`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${secretKey}`,
              Accept: "application/json",
            },
          },
        );
        const verifyJson = await verifyRes.json().catch(() => null);
        const vStatus = String(verifyJson?.data?.status || "").toUpperCase();
        const vCurrency = String(verifyJson?.data?.currency || "").toUpperCase();
        const vAmount = Number(verifyJson?.data?.amount || 0);

        if (
          verifyRes.ok &&
          verifyJson?.status === "success" &&
          vStatus === "SUCCESSFUL" &&
          vCurrency === "NGN" &&
          vAmount > 0
        ) {
          return {
            verified: true,
            verifiedAmount: vAmount,
            verifyData: verifyJson.data,
          };
        }

        if (verifyRes.status >= 500) {
          lastTransientError = true;
        }
      } catch (err) {
        logger?.error?.(
          `❌ [Webhook Verify Error]: /v3/transactions/${txData.id}/verify failed:`,
          err?.message || err,
        );
        lastTransientError = true;
      }
    }

    // Fallback for PSA Wallet Funding events when /v3/transactions/{id}/verify does not index the subaccount transfer ID
    const acctRef = String(
      userData?.accountReference || userData?.account_reference || "",
    ).trim();
    if (
      (isPsaWalletFundingEvent(eventType) || isLegacyInboundPsaTransfer(eventType, txData)) &&
      acctRef
    ) {
      try {
        const psaRes = await activeFetch(
          `https://api.flutterwave.com/v3/payout-subaccounts/${encodeURIComponent(acctRef)}/transactions?currency=NGN`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${secretKey}`,
              Accept: "application/json",
            },
          },
        );
        const psaJson = await psaRes.json().catch(() => null);
        if (psaRes.ok && psaJson?.status === "success" && Array.isArray(psaJson.data)) {
          const targetRef = String(txData.reference || txData.flw_ref || "").trim();
          const targetId = txData.id !== undefined && txData.id !== null ? String(txData.id) : "";
          const match = psaJson.data.find((item) => {
            const itemRef = String(item?.reference || "").trim();
            const itemId = item?.id !== undefined && item?.id !== null ? String(item.id) : "";
            return (targetId && itemId === targetId) || (targetRef && itemRef === targetRef);
          });
          if (
            match &&
            String(match.status || "").toUpperCase() === "SUCCESSFUL" &&
            Number(match.amount || 0) > 0
          ) {
            return {
              verified: true,
              verifiedAmount: Number(match.amount),
              verifyData: match,
            };
          }
        } else if (psaRes.status >= 500) {
          lastTransientError = true;
        }
      } catch (psaErr) {
        logger?.error?.(
          "❌ [Webhook PSA Verify Error]: subaccount transactions lookup failed:",
          psaErr?.message || psaErr,
        );
        lastTransientError = true;
      }
    }

    return {
      verified: false,
      verifiedAmount: 0,
      verifyData: null,
      transientError: lastTransientError,
    };
  }

  /**
   * Idempotently credits inbound PSA/virtual-account deposits with the FULL verified amount,
   * storing fee & stamp duty expectations strictly as metadata.
   */
  async function processInboundDepositCore({
    eventType,
    txData = {},
    userID,
    customFetch = null,
    skipNotify = false,
  }) {
    const userRef = db.collection("users").doc(userID);
    const preUserSnap = await userRef.get();
    if (!preUserSnap.exists) {
      throw new Error(`User ${userID} does not exist`);
    }
    const preUserData = preUserSnap.data() || {};

    const rawDepositRef = String(
      txData.reference ||
      txData.flw_ref ||
      txData.tx_ref ||
      txData.id ||
      `${txData.account_number || "psa"}-${txData.created_at || ""}`,
    ).trim();
    const sessionId =
      rawDepositRef.replace(/^PSA_/i, "").trim() ||
      String(txData.id || Date.now());

    const incomingStatus = String(txData.status || "").toUpperCase();
    const isSuccessful = incomingStatus === "SUCCESSFUL";
    const rawAmount = Number(
      txData.amount || txData.charged_amount || txData.settlement_amount || 0,
    );

    let creditAmount = rawAmount;
    let verifyData = null;

    if (isSuccessful && rawAmount > 0) {
      const verifyResult = await verifyInboundDepositWithFlutterwave({
        txData,
        eventType,
        userData: preUserData,
        customFetch,
      });
      if (!verifyResult.verified) {
        if (verifyResult.transientError) {
          const err = new Error("Temporary Flutterwave verification failure");
          err.isTransientVerificationError = true;
          throw err;
        }
        logger?.error?.(
          `❌ [Webhook Verify Rejected]: flwId=${txData.id || "none"}, eventType=${eventType}`,
        );
        return {
          status: "verification_failed",
          credited: false,
          duplicate: false,
        };
      }
      creditAmount = Number(verifyResult.verifiedAmount || rawAmount);
      verifyData = verifyResult.verifyData;
    }

    const feeMetadata = extractDepositFeeMetadata({
      txData,
      verifyData,
      creditedAmount: creditAmount,
    });

    const webhookId = buildWebhookIdempotencyKey(eventType, txData, sessionId);

    const senderName =
      String(
        txData.meta?.sender_name ||
        txData.customer?.name ||
        txData.fullname ||
        "External Sender",
      )
        .replace(/^PAYOUTSUB\s+/i, "")
        .trim() || "External Sender";
    const senderAccountNumber = txData.meta?.sender_account_number || "";
    const senderBankCode = txData.meta?.sender_bank_code || "";
    const recipientAccountNumber =
      txData.account_number ||
      txData.account?.account_number ||
      preUserData.accountNumber ||
      "";
    const recipientBankName =
      txData.bank_name && String(txData.bank_name).toLowerCase() !== "wallet"
        ? txData.bank_name
        : preUserData.bankName || "Wema Bank PLC";

    const { paywakaRef, duplicate, credited } = await db.runTransaction(async (t) => {
      const processedRef = db.collection("processed_webhooks").doc(webhookId);
      const sessionLockRef = db.collection("deposit_sessions").doc(sessionId);
      const [userDoc, processedSnap, sessionSnap] = await Promise.all([
        t.get(userRef),
        t.get(processedRef),
        t.get(sessionLockRef),
      ]);

      if (!userDoc.exists) {
        throw new Error(`User ${userID} does not exist`);
      }

      const paywakaRef =
        sessionSnap.exists && sessionSnap.data()?.tx_ref
          ? sessionSnap.data().tx_ref
          : generatePaywakaRef("default");

      const txDocRef = userRef.collection("Transactions").doc(paywakaRef);
      const existingTx = await t.get(txDocRef);

      const sessionStatusUpper = String(sessionSnap.data()?.status || "").toUpperCase();
      const existingStatusUpper = String(existingTx.data()?.status || "").toUpperCase();
      const alreadyDone =
        processedSnap.exists ||
        (sessionSnap.exists && ["SUCCESSFUL", "FAILED", "CANCELLED"].includes(sessionStatusUpper)) ||
        (existingTx.exists &&
          ["SUCCESSFUL", "COMPLETED", "FAILED", "CANCELLED"].includes(existingStatusUpper));

      if (alreadyDone) {
        return { paywakaRef, duplicate: true, credited: false };
      }

      const uData = userDoc.data() || {};
      const recipientName =
        `${uData.firstName || ""} ${uData.lastName || ""}`.trim() ||
        uData.userName ||
        "PayWaka User";

      let txCredited = false;
      if (isSuccessful && creditAmount > 0) {
        t.update(userRef, {
          walletBalance: admin.firestore.FieldValue.increment(creditAmount),
          walletBalanceKobo: admin.firestore.FieldValue.increment(toKobo(creditAmount)),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        txCredited = true;
      }

      const isoNow =
        txData.created_at || txData.createdAt || new Date().toISOString();
      const createdTimestamp =
        existingTx.exists && existingTx.data()?.createdAt
          ? existingTx.data().createdAt
          : txData.created_at || txData.createdAt
            ? admin.firestore.Timestamp.fromDate(new Date(txData.created_at || txData.createdAt))
            : admin.firestore.FieldValue.serverTimestamp();

      const depositTxPayload = stripUndefined({
        ...txData,
        tx_ref: paywakaRef,
        reference: paywakaRef,
        sessionId,
        flw_ref: rawDepositRef,
        flwTransferId: txData.id || null,
        webhookEventType: eventType,
        userId: userID,
        uid: userID,
        recipientUid: userID,
        recipientName,
        amount: creditAmount,
        amountKobo: toKobo(creditAmount),
        fee: 0,
        feeKobo: 0,
        gatewayFee: feeMetadata.gatewayFee,
        stampDuty: feeMetadata.stampDuty,
        expectedStampDuty: feeMetadata.expectedStampDuty,
        expectedPlatformCost: feeMetadata.expectedPlatformCost,
        currency: txData.currency || "NGN",
        type: "inflow",
        category: "Wallet Funding",
        transactionType: "deposit",
        isP2P: false,
        title: `Transfer from ${senderName}`,
        senderName,
        senderAccountNumber,
        senderBankCode,
        recipientAccountNumber,
        recipientBankName,
        narration: txData.narration || `Transfer from ${senderName}`,
        status: isSuccessful ? "SUCCESSFUL" : incomingStatus || "FAILED",
        created_at: isoNow,
        createdAt: createdTimestamp,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      t.set(processedRef, {
        webhookId,
        eventType,
        tx_ref: paywakaRef,
        sessionId,
        uid: userID,
        amount: creditAmount,
        status: isSuccessful ? "SUCCESSFUL" : incomingStatus || "FAILED",
        processedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      t.set(
        sessionLockRef,
        {
          sessionId,
          rawFlwRef: rawDepositRef,
          tx_ref: paywakaRef,
          uid: userID,
          amount: creditAmount,
          senderName,
          gatewayFee: feeMetadata.gatewayFee,
          stampDuty: feeMetadata.stampDuty,
          expectedPlatformCost: feeMetadata.expectedPlatformCost,
          status: isSuccessful ? "SUCCESSFUL" : incomingStatus || "FAILED",
          createdAt: sessionSnap.exists
            ? sessionSnap.data().createdAt
            : admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      t.set(
        db.collection("transfer_references").doc(paywakaRef),
        {
          reference: paywakaRef,
          tx_ref: paywakaRef,
          sessionId,
          rawFlwRef: rawDepositRef,
          type: "DEPOSIT",
          uid: userID,
          amount: creditAmount,
          gatewayFee: feeMetadata.gatewayFee,
          stampDuty: feeMetadata.stampDuty,
          expectedPlatformCost: feeMetadata.expectedPlatformCost,
          status: isSuccessful ? "SUCCESSFUL" : incomingStatus || "FAILED",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      t.set(txDocRef, depositTxPayload, { merge: true });
      await writeUpperLevelTransaction(paywakaRef, depositTxPayload, t);
      return { paywakaRef, duplicate: false, credited: txCredited };
    });

    if (duplicate) {
      logger?.info?.(
        `⚡ [Idempotent Deposit Webhook]: webhookId=${webhookId}, sessionId=${sessionId} already processed for user ${userID}`,
      );
    } else if (credited) {
      logger?.info?.(
        `💰 [Deposit Credited]: Credited full ₦${creditAmount} to user ${userID} (ref=${paywakaRef}, event=${eventType})`,
      );
      if (!skipNotify && typeof notifyUserSafe === "function") {
        await notifyUserSafe({
          uid: userID,
          title: "Wallet Credited",
          message: `₦${creditAmount.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} from ${senderName} has been added to your wallet.`,
          type: "success",
          category: "wallet",
          details: `Ref: ${paywakaRef}`,
          link: "/wallet",
        });
      }
    }

    return {
      status: "success",
      duplicate,
      credited,
      tx_ref: paywakaRef,
      sessionId,
      webhookId,
      amount: creditAmount,
      feeMetadata,
    };
  }

  /**
   * Authoritative, atomic, single-execution withdrawal failure reversal.
   * Guarantees concurrent HTTP 400 rejections, `transfer.completed` FAILED webhooks,
   * and `verifyWithdrawalStatus` polls can NEVER refund the same withdrawal twice.
   */
  async function reverseFailedWithdrawalOnce({
    uid,
    reference,
    failureReason = "",
    completeMessage = "",
    flwData = null,
    source = "webhook",
    webhookId = null,
    skipNotify = false,
  }) {
    const cleanUid = String(uid || "").trim();
    const cleanRef = String(reference || "").trim();
    if (!cleanUid || !cleanRef) {
      throw new Error("reverseFailedWithdrawalOnce requires uid and reference.");
    }

    const userRef = db.collection("users").doc(cleanUid);
    const mainTxDoc = userRef.collection("Transactions").doc(cleanRef);
    const refLockDoc = db.collection("transfer_references").doc(cleanRef);
    const processedRef = webhookId
      ? db.collection("processed_webhooks").doc(String(webhookId))
      : null;

    const outcome = await db.runTransaction(async (t) => {
      const reads = [t.get(userRef), t.get(mainTxDoc)];
      if (processedRef) reads.push(t.get(processedRef));

      const [userSnap, existingDoc, processedSnap] = await Promise.all(reads);

      if (!userSnap.exists) {
        throw new Error(`User ${cleanUid} not found`);
      }

      const existingData = existingDoc.exists ? existingDoc.data() || {} : {};
      const currentStatusUpper = String(existingData.status || "").toUpperCase();
      const alreadyTerminal =
        existingData.refunded === true ||
        Boolean(existingData.refundedAt) ||
        ["SUCCESSFUL", "FAILED", "CANCELLED"].includes(currentStatusUpper) ||
        Boolean(processedSnap?.exists);

      // Phase 1 read for daily limit rollback MUST happen BEFORE any t.set/t.update!
      const principalNaira = Number(
        existingData.amount ?? flwData?.amount ?? 0,
      );
      const rollbackKobo = Number(
        existingData.limitRecordedKobo ?? existingData.amountKobo ?? toKobo(principalNaira),
      );
      const rollbackDateKey =
        existingData.limitDateKey ||
        (typeof getLagosDateParts === "function" ? getLagosDateParts(new Date()).dateKey : null);
      const shouldRollbackLimit =
        !alreadyTerminal &&
        Boolean(limitsEngine) &&
        !existingData.dailyLimitRolledBack &&
        rollbackKobo > 0 &&
        Boolean(rollbackDateKey);
      const dailyRef = shouldRollbackLimit
        ? userRef.collection("daily_totals").doc(rollbackDateKey)
        : null;
      const dailySnap = dailyRef ? await t.get(dailyRef) : null;

      if (alreadyTerminal) {
        if (processedRef && !processedSnap?.exists) {
          t.set(processedRef, {
            webhookId,
            eventType: "transfer.completed",
            reference: cleanRef,
            uid: cleanUid,
            status: "IGNORED_ALREADY_TERMINAL",
            existingStatus: currentStatusUpper || null,
            processedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
        return {
          refundedNow: false,
          alreadyTerminal: true,
          existingStatus: currentStatusUpper || "TERMINAL",
          refundNaira: 0,
        };
      }

      const feeNaira =
        existingData.fee !== undefined
          ? Number(existingData.fee)
          : Number(calculateExternalTransferFeeKobo(toKobo(principalNaira)) / 100);
      const totalRefundKobo =
        existingData.totalDebitKobo !== undefined
          ? Number(existingData.totalDebitKobo)
          : toKobo(principalNaira + feeNaira);
      const totalRefundNaira = toNairaNumber(totalRefundKobo);

      if (totalRefundKobo > 0) {
        t.update(userRef, {
          walletBalance: admin.firestore.FieldValue.increment(totalRefundNaira),
          walletBalanceKobo: admin.firestore.FieldValue.increment(totalRefundKobo),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      let dailyLimitRolledBack = Boolean(existingData.dailyLimitRolledBack);
      if (shouldRollbackLimit && dailyRef && dailySnap?.exists) {
        limitsEngine.applyDailyLimitRollbackTx(t, {
          uid: cleanUid,
          dailyRef,
          dailySnap,
          rollbackKobo,
        });
        dailyLimitRolledBack = true;
      }

      const resolvedCompleteMessage =
        String(completeMessage || flwData?.complete_message || "").trim() || null;
      const resolvedReason = String(
        failureReason ||
        resolvedCompleteMessage ||
        flwData?.provider_response ||
        flwData?.message ||
        "Transfer was declined by destination bank",
      ).trim();

      const cleanFullname = String(flwData?.fullname || "")
        .replace(/^PAYOUTSUB\s+/i, "")
        .trim();
      const recipientName =
        existingData.recipientName ||
        existingData.accountHolder ||
        cleanFullname ||
        flwData?.bank_name ||
        "Beneficiary";
      const recipientBankName =
        existingData.recipientBankName ||
        existingData.bankName ||
        flwData?.bank_name ||
        "Bank";
      const recipientAccountNumber =
        existingData.recipientAccountNumber ||
        existingData.account_number ||
        flwData?.account_number ||
        "";

      const failedTxPatch = stripUndefined({
        ...(flwData && typeof flwData === "object" ? flwData : {}),
        tx_ref: cleanRef,
        reference: cleanRef,
        flw_ref: flwData?.reference || flwData?.flw_ref || existingData.flw_ref || cleanRef,
        flwTransferId: flwData?.id || existingData.flwTransferId || null,
        flwData: flwData || existingData.flwData || null,
        userId: cleanUid,
        uid: cleanUid,
        senderUid: existingData.senderUid || cleanUid,
        senderName: existingData.senderName || "PayWaka User",
        amount: principalNaira,
        amountKobo: existingData.amountKobo ?? toKobo(principalNaira),
        fee: feeNaira,
        feeKobo: existingData.feeKobo ?? toKobo(feeNaira),
        totalDebit: totalRefundNaira,
        totalDebitKobo: totalRefundKobo,
        currency: flwData?.currency || existingData.currency || "NGN",
        type: "outflow",
        category: "Withdrawal",
        transactionType: "withdrawal",
        isP2P: false,
        title: existingData.title || `Transfer to ${recipientName}`,
        recipientName,
        accountHolder: existingData.accountHolder || recipientName,
        bankName: recipientBankName,
        recipientBankName,
        recipientAccountNumber,
        narration:
          existingData.narration ||
          flwData?.narration ||
          `Transfer to ${recipientName} | ${cleanRef}`,
        status: "FAILED",
        refunded: true,
        refundedAt: admin.firestore.FieldValue.serverTimestamp(),
        refundSource: source,
        dailyLimitRolledBack,
        failureReason: resolvedReason,
        complete_message: resolvedCompleteMessage,
        createdAt:
          existingDoc.exists && existingData.createdAt
            ? existingData.createdAt
            : admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      t.set(mainTxDoc, failedTxPatch, { merge: true });
      t.set(
        refLockDoc,
        {
          status: "FAILED",
          refunded: true,
          refundSource: source,
          failureReason: resolvedReason,
          complete_message: resolvedCompleteMessage,
          flwData: flwData || null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await writeUpperLevelTransaction(cleanRef, failedTxPatch, t);

      if (existingData.feeRef) {
        const feePatch = {
          uid: cleanUid,
          userId: cleanUid,
          status: "FAILED",
          refunded: true,
          failureReason: "Parent transfer failed; fee refunded",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        t.set(userRef.collection("Transactions").doc(existingData.feeRef), feePatch, {
          merge: true,
        });
        await writeUpperLevelTransaction(existingData.feeRef, feePatch, t);
      }

      if (processedRef) {
        t.set(processedRef, {
          webhookId,
          eventType: "transfer.completed",
          reference: cleanRef,
          uid: cleanUid,
          status: "PROCESSED_FAILED_REFUND",
          refundNaira: totalRefundNaira,
          processedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      return {
        refundedNow: true,
        alreadyTerminal: false,
        refundNaira: totalRefundNaira,
        principalNaira,
        feeNaira,
        failureReason: resolvedReason,
        complete_message: resolvedCompleteMessage,
      };
    });

    if (outcome?.refundedNow) {
      logger?.info?.(
        `🔄 [Withdrawal Refund]: Refunded ₦${outcome.refundNaira} (Principal ₦${outcome.principalNaira} + Fee ₦${outcome.feeNaira}) to user ${cleanUid} via ${source} (ref=${cleanRef})`,
      );
      if (!skipNotify && typeof notifyUserSafe === "function") {
        await notifyUserSafe({
          uid: cleanUid,
          title: "Transfer Failed & Refunded",
          message: `Your ₦${Number(outcome.principalNaira || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} bank transfer could not be completed and has been refunded to your wallet.`,
          type: "alert",
          category: "transfer",
          details: `Ref: ${cleanRef}`,
          link: "/wallet",
        });
      }
    }

    return outcome;
  }

  return {
    recordRedactedWebhookDebug,
    resolveWebhookUser,
    verifyInboundDepositWithFlutterwave,
    processInboundDepositCore,
    reverseFailedWithdrawalOnce,
  };
}

