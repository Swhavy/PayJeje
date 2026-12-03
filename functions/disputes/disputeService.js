import admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";
import {
  ADMIN_REPORT_EMAIL,
  ASSISTANT_NAME,
  AUTO_CREDIT_MISSED_DEPOSITS,
  AUTO_REFUND_LIMIT,
  MAX_CHAT_MESSAGES_PER_DAY,
  MAX_DISPUTES_PER_DAY,
  MAX_FEEDBACK_PER_DAY,
  UNVERIFIED_CLAIM_COOLDOWN_MS,
  UNVERIFIED_CLAIM_COOLDOWN_THRESHOLD_7D,
  getLagosIsoWeekInfo,
  getPreviousLagosIsoWeekKey,
} from "./config.js";
import { CATEGORY_IDS, getCategoryConfig } from "./categories.js";
import { renderPadiTemplate } from "./templates.js";
import {
  classifyDispute,
  classifyFeedback,
  classifyPadiIntent,
} from "./classifier.js";
import {
  WALLET_DISABLED_FAQ_OVERRIDES,
  getClarificationChips,
  getPublicFaqDropdownItems,
  getStaticFaqReply,
  sanitizeConversationalReply,
  scrubSensitiveOutput,
} from "./publicKnowledgeBase.js";

const MONEY_DISPUTE_CATEGORIES = new Set([
  "deposit_not_credited",
  "withdrawal_pending",
  "withdrawal_failed",
  "vtu_not_delivered",
  "electricity_token_missing",
  "cable_not_activated",
  "double_charge",
  "wrong_recipient",
]);

const WALLET_COMING_SOON_DISPUTE_MESSAGE =
  "PayWaka wallets, transfers, and bill payments are coming soon, so wallet refunds and reversals are not active yet. I can help with Meal Vouchers or account security right away, or email support@paywakaapp.com.";
import { verifyClubKonnectDispute } from "./verifiers/clubkonnect.js";
import {
  verifyFlutterwaveDeposit,
  verifyFlutterwaveWithdrawal,
} from "./verifiers/flutterwave.js";
import {
  verifyDoubleCharge,
  verifyMealVoucher,
  verifyWithdrawalReversal,
} from "./verifiers/ledger.js";
import { evaluateDisputeRules } from "./rulesEngine.js";
import { executeDisputeAction, writePadiAuditLog } from "./actions.js";
import { getPadiWeeklyDigestEmailHtml } from "../emailTemplates.js";

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "string" || typeof ts === "number") {
    const ms = Date.parse(String(ts));
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

function sanitizeEvidence(obj) {
  if (!obj || typeof obj !== "object") return {};
  const clone = structuredClone(obj);
  const blockedKeys = new Set(["apiKey", "APIKey", "pin", "secret", "password", "tokenSecret"]);
  for (const key of Object.keys(clone)) {
    if (blockedKeys.has(key)) delete clone[key];
  }
  return clone;
}

function normalizeBackendServiceType(txn = {}) {
  if (txn?._source === "voucher") return "voucher";
  if (txn?.serviceType) return String(txn.serviceType).toLowerCase();
  const raw =
    `${txn?.category || ""} ${txn?.transactionType || ""} ${txn?.type || ""} ${txn?.title || ""}`.toLowerCase();
  if (raw.includes("voucher") || raw.includes("meal")) return "voucher";
  if (raw.includes("airtime")) return "airtime";
  if (raw.includes("data")) return "data";
  if (raw.includes("elec")) return "electricity";
  if (
    raw.includes("cable") ||
    raw.includes("dstv") ||
    raw.includes("gotv") ||
    raw.includes("startimes")
  ) {
    return "cable";
  }
  if (raw.includes("withdraw") || raw.includes("p2p") || raw.includes("transfer to")) {
    return "withdrawal";
  }
  if (raw.includes("deposit") || raw.includes("funding") || raw.includes("inflow")) {
    return "deposit";
  }
  return "other";
}

function doesTxnMatchCategory(txn, categoryId) {
  if (!txn) return false;
  const cfg = getCategoryConfig(categoryId);
  if (cfg.appliesTo.includes("any")) return true;
  const svc = normalizeBackendServiceType(txn);
  return cfg.appliesTo.includes(svc);
}

export function createPadiDisputeService({
  db,
  FLW_SECRET_KEY,
  verifyClubKonnectOrderStatus,
  refundPurchaseFundsCore,
  reverseFailedWithdrawalOnce = null,
  notifyUserSafe,
  getResendClient,
  getResendFromAddress,
  getPaywakaLogoAttachment,
  verifyAdmin,
  featureFlagsService = null,
  invokeModelFn = null,
  fetchFn = fetch,
  logger = console,
}) {
  async function resolveWalletEnabled() {
    if (!featureFlagsService) return true;
    return Boolean(await featureFlagsService.isWalletEnabled());
  }

  async function checkAndIncrementDailyRateLimit(collectionName, uid, maxPerDay) {
    const { dateKey } = getLagosIsoWeekInfo(new Date());
    const ref = db.collection(collectionName).doc(`${uid}_${dateKey}`);
    const allowed = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const count = snap.exists ? Number(snap.data()?.count || 0) : 0;
      if (count >= maxPerDay) return false;
      tx.set(
        ref,
        {
          uid,
          dateKey,
          count: count + 1,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      return true;
    });
    if (!allowed) {
      throw new HttpsError(
        "resource-exhausted",
        `Daily limit (${maxPerDay}/day) reached. Please wait until tomorrow or check your existing tickets.`,
      );
    }
  }

  async function findUserTransaction(uid, txnIdOrRef) {
    const cleanRef = String(txnIdOrRef || "").trim();
    if (!cleanRef) return null;

    const userTxSnap = await db
      .collection("users")
      .doc(uid)
      .collection("Transactions")
      .doc(cleanRef)
      .get();
    if (userTxSnap.exists) {
      return { id: userTxSnap.id, _source: "transaction", ...userTxSnap.data() };
    }

    const voucherSnap = await db.collection("meal_vouchers").doc(cleanRef).get();
    if (voucherSnap.exists && voucherSnap.data()?.userId === uid) {
      return {
        id: voucherSnap.id,
        tx_ref: voucherSnap.id,
        category: "Voucher",
        _source: "voucher",
        ...voucherSnap.data(),
      };
    }

    const voucherCodeSnap = await db
      .collection("meal_vouchers")
      .where("userId", "==", uid)
      .where("voucherCode", "==", cleanRef)
      .limit(1)
      .get();
    if (!voucherCodeSnap.empty) {
      const d = voucherCodeSnap.docs[0];
      return {
        id: d.id,
        tx_ref: d.id,
        category: "Voucher",
        _source: "voucher",
        ...d.data(),
      };
    }

    return null;
  }

  async function getRecentUserTransactions(uid, limitCount = 10) {
    const snap = await db
      .collection("users")
      .doc(uid)
      .collection("Transactions")
      .orderBy("createdAt", "desc")
      .limit(limitCount)
      .get();

    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        tx_ref: data.tx_ref || data.reference || d.id,
        title: data.title || data.category || "Transaction",
        category: data.category || "Other",
        amount: Number(data.amount || 0),
        status: data.status || "unknown",
        customerId: data.customerId || data.phone || data.meterNo || data.smartCardNo || "",
        createdAtMs: toMillis(data.createdAt || data.created_at),
      };
    });
  }

  async function runVerifier({ category, uid, txn, nowMs }) {
    const cfg = getCategoryConfig(category);
    if (cfg.verifier === "clubkonnect") {
      return await verifyClubKonnectDispute({
        txn,
        verifyClubKonnectOrderStatus,
      });
    }
    if (cfg.verifier === "flutterwave") {
      const flwSecretKey =
        typeof FLW_SECRET_KEY?.value === "function" ? FLW_SECRET_KEY.value() : "";
      if (category === "deposit_not_credited") {
        const flwRes = await verifyFlutterwaveDeposit({ txn, flwSecretKey, fetchFn });
        const alreadyCredited = Boolean(
          txn && String(txn.status || "").toUpperCase() === "SUCCESSFUL",
        );
        return { ...flwRes, alreadyCredited };
      }
      const [flwRes, revRes] = await Promise.all([
        verifyFlutterwaveWithdrawal({ txn, flwSecretKey, fetchFn }),
        verifyWithdrawalReversal({ db, uid, txn }),
      ]);
      return { ...flwRes, reversalExists: revRes.reversalExists };
    }
    if (cfg.verifier === "ledger") {
      if (category === "double_charge") {
        return await verifyDoubleCharge({
          db,
          uid,
          txn,
          verifyClubKonnectOrderStatus,
        });
      }
      if (category.startsWith("voucher_")) {
        const voucherId = txn?.id || txn?.voucherId || txn?.tx_ref || "";
        return await verifyMealVoucher({ db, uid, voucherId, nowMs });
      }
      return { status: "verified" };
    }
    return { status: "none" };
  }

  function buildStatIncrements({ category, status, serviceName, merchantName }) {
    const inc = {
      totalDisputes: admin.firestore.FieldValue.increment(1),
      [`byCategory.${category}`]: admin.firestore.FieldValue.increment(1),
      [`byOutcome.${status}`]: admin.firestore.FieldValue.increment(1),
    };
    if (serviceName) {
      const safeSvc = String(serviceName).toLowerCase().replace(/[^a-z0-9_]/g, "_");
      inc[`byService.${safeSvc}`] = admin.firestore.FieldValue.increment(1);
    }
    if (merchantName && category.startsWith("voucher_")) {
      const safeMerch = String(merchantName).toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40);
      inc[`byMerchant.${safeMerch}`] = admin.firestore.FieldValue.increment(1);
    }
    return inc;
  }

  async function checkUnverifiedCooldown(uid, nowMs = Date.now()) {
    const snap = await db.collection("padi_dispute_cooldowns").doc(uid).get();
    if (!snap.exists) return false;
    const until = Number(snap.data()?.cooldownUntilMs || 0);
    return until > nowMs;
  }

  async function recordUnverifiedClaim(uid, reason, nowMs = Date.now()) {
    const ref = db.collection("padi_dispute_cooldowns").doc(uid);
    const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
    const cooldownTriggered = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prev = snap.exists && Array.isArray(snap.data()?.unverifiedTimestamps)
        ? snap.data().unverifiedTimestamps.map(Number).filter((ts) => ts >= sevenDaysAgo)
        : [];
      const nextTimestamps = [...prev, nowMs].slice(-20);
      const hitThreshold = nextTimestamps.length >= UNVERIFIED_CLAIM_COOLDOWN_THRESHOLD_7D;
      const patch = {
        uid,
        unverifiedTimestamps: nextTimestamps,
        lastReason: String(reason || "unverified"),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (hitThreshold) {
        patch.cooldownUntilMs = nowMs + UNVERIFIED_CLAIM_COOLDOWN_MS;
      }
      tx.set(ref, patch, { merge: true });
      return hitThreshold ? nextTimestamps.length : 0;
    });

    if (cooldownTriggered > 0) {
      await writePadiAuditLog({
        db,
        action: "PADI_UNVERIFIED_CLAIM_COOLDOWN",
        uid,
        details: { reason, count7d: cooldownTriggered },
      });
    }
  }

  async function openDisputeCore({ uid, data = {} }) {
    if (!uid) {
      throw new HttpsError("unauthenticated", "Authentication required.");
    }

    const nowMs = Date.now();
    const walletEnabled = await resolveWalletEnabled();
    const source = data.source === "button" ? "button" : "freetext";
    const requestedCategory =
      typeof data.category === "string" && CATEGORY_IDS.includes(data.category)
        ? data.category
        : null;
    const rawTxnId = String(data.txnId || "").trim() || null;
    const paymentRef = String(data.paymentRef || "").trim() || null;
    const userNote = String(data.userNote || "").trim().slice(0, 1000);
    const userRequestedManualReview = Boolean(data.requestManualReview);
    const confirmSecurityLock = Boolean(data.confirmSecurityLock);

    // 1. Dedupe: 1 active open dispute per txnId
    if (rawTxnId) {
      const existingSnap = await db
        .collection("disputes")
        .where("uid", "==", uid)
        .where("txnId", "==", rawTxnId)
        .limit(5)
        .get();
      const activeDoc = existingSnap.docs.find((d) =>
        ["open", "awaiting_provider", "escalated"].includes(d.data()?.status),
      );
      if (activeDoc) {
        const dData = activeDoc.data();
        return {
          ok: true,
          duplicate: true,
          disputeId: activeDoc.id,
          status: dData.status,
          priority: dData.priority,
          category: dData.category,
          templateId: dData.outcomeTemplate,
          message: dData.latestMessage || renderPadiTemplate(dData.outcomeTemplate, dData.templateVars),
        };
      }
    }

    // 2. Load txn if provided
    let txn = rawTxnId ? await findUserTransaction(uid, rawTxnId) : null;

    // 3. Classify if free-text or optional note on button flow
    let classifier = null;
    if (
      (source === "freetext" || userNote.length > 0) &&
      !(confirmSecurityLock && requestedCategory === "account_security")
    ) {
      classifier = await classifyDispute({
        userText: userNote,
        fallbackCategory: requestedCategory || "unclassified",
        txnContext: txn,
        invokeModelFn,
        logger,
      });
    }

    let resolvedCategory = requestedCategory || classifier?.category || "unclassified";
    if (classifier?.fraudSignals === true) {
      resolvedCategory = "account_security";
    }

    // 3b. Active account compromise in free-text requires explicit 1-tap confirmation
    if (resolvedCategory === "account_security" && source === "freetext" && !confirmSecurityLock) {
      return {
        ok: true,
        mode: "confirm_security_lock",
        requiresSecurityConfirmation: true,
        pendingNote: userNote,
        category: "account_security",
        message: renderPadiTemplate("security_confirm_prompt"),
      };
    }

    // 3b2. Wallet/bill/transfer disputes are informational while wallets are coming soon
    if (!walletEnabled && MONEY_DISPUTE_CATEGORIES.has(resolvedCategory)) {
      return {
        ok: true,
        mode: "chat",
        status: "info",
        walletNotLive: true,
        category: resolvedCategory,
        message: WALLET_COMING_SOON_DISPUTE_MESSAGE,
      };
    }

    // 3c. Never escalate unclassified / other claims blindly
    if (resolvedCategory === "other" || resolvedCategory === "unclassified") {
      if (rawTxnId && !txn) {
        await checkAndIncrementDailyRateLimit("dispute_rate_limits", uid, MAX_DISPUTES_PER_DAY);
        await recordUnverifiedClaim(uid, "no_matching_transaction", nowMs);
        await writePadiAuditLog({
          db,
          action: "PADI_UNVERIFIED_CLAIM_REJECTED",
          uid,
          txnId: rawTxnId,
          details: { category: resolvedCategory, reason: "no_matching_transaction" },
        });
        return {
          ok: true,
          status: "rejected_unverified",
          priority: "P2",
          category: resolvedCategory,
          templateId: "no_matching_transaction",
          message: renderPadiTemplate("no_matching_transaction"),
        };
      }
      return {
        ok: true,
        status: "needs_clarification",
        needsClarification: true,
        clarificationChips: CLARIFICATION_CHIPS,
        category: resolvedCategory,
        templateId: "needs_clarification",
        message: renderPadiTemplate("needs_clarification"),
      };
    }

    // 3d. Cooldown guard after repeated fake/unverified claims (never blocks confirmed security)
    if (resolvedCategory !== "account_security" && (await checkUnverifiedCooldown(uid, nowMs))) {
      return {
        ok: true,
        status: "rejected_unverified",
        priority: "P2",
        category: resolvedCategory,
        templateId: "dispute_cooldown",
        message: renderPadiTemplate("dispute_cooldown"),
      };
    }

    // 4. For non-security claims, match txnRef / paymentRef or enforce strict evidence binding
    if (!txn && resolvedCategory !== "account_security") {
      const candidateLookupRef = classifier?.txnRef || paymentRef;
      if (candidateLookupRef) {
        txn = await findUserTransaction(uid, candidateLookupRef);
      }

      if (!txn && resolvedCategory === "deposit_not_credited") {
        const depositRef = paymentRef || classifier?.txnRef || rawTxnId || null;
        if (!depositRef) {
          return {
            ok: true,
            status: "needs_reference",
            needsReference: true,
            category: "deposit_not_credited",
            pendingNote: userNote,
            templateId: "needs_deposit_reference",
            message: renderPadiTemplate("needs_deposit_reference"),
          };
        }
        txn = {
          id: depositRef,
          tx_ref: depositRef,
          category: "Deposit",
          _lookupOnly: true,
        };
      } else if (!txn) {
        if (source === "freetext" && !rawTxnId && !paymentRef) {
          const recentTransactions = await getRecentUserTransactions(uid, 10);
          if (recentTransactions.length > 0) {
            return {
              ok: true,
              needsTxnSelection: true,
              classifier,
              recentTransactions,
            };
          }
        }
        await checkAndIncrementDailyRateLimit("dispute_rate_limits", uid, MAX_DISPUTES_PER_DAY);
        await recordUnverifiedClaim(uid, "no_matching_transaction", nowMs);
        await writePadiAuditLog({
          db,
          action: "PADI_UNVERIFIED_CLAIM_REJECTED",
          uid,
          txnId: rawTxnId || paymentRef || null,
          details: { category: resolvedCategory, reason: "no_matching_transaction" },
        });
        return {
          ok: true,
          status: "rejected_unverified",
          priority: "P2",
          category: resolvedCategory,
          templateId: "no_matching_transaction",
          message: renderPadiTemplate("no_matching_transaction"),
        };
      }
    }

    // 4b. Validate transaction type matches claimed category
    if (txn && !txn._lookupOnly && resolvedCategory !== "account_security") {
      if (!doesTxnMatchCategory(txn, resolvedCategory)) {
        await checkAndIncrementDailyRateLimit("dispute_rate_limits", uid, MAX_DISPUTES_PER_DAY);
        await recordUnverifiedClaim(uid, "category_txn_mismatch", nowMs);
        await writePadiAuditLog({
          db,
          action: "PADI_UNVERIFIED_CLAIM_REJECTED",
          uid,
          txnId: txn.id || rawTxnId || null,
          details: {
            category: resolvedCategory,
            txnCategory: txn.category || normalizeBackendServiceType(txn),
            reason: "category_txn_mismatch",
          },
        });
        return {
          ok: true,
          status: "rejected_unverified",
          priority: "P2",
          category: resolvedCategory,
          templateId: "category_txn_mismatch",
          message: renderPadiTemplate("category_txn_mismatch", {
            categoryLabel: getCategoryConfig(resolvedCategory).label,
            txnCategory: txn.category || normalizeBackendServiceType(txn),
          }),
        };
      }
    }

    // 5. Daily rate limit (5/user/day)
    await checkAndIncrementDailyRateLimit("dispute_rate_limits", uid, MAX_DISPUTES_PER_DAY);

    const verification = await runVerifier({
      category: resolvedCategory,
      uid,
      txn,
      nowMs,
    });

    const decision = evaluateDisputeRules({
      category: resolvedCategory,
      classifier: classifier || {},
      txn,
      verification,
      userRequestedManualReview,
      config: {
        autoRefundLimit: AUTO_REFUND_LIMIT,
        autoCreditMissedDeposits: AUTO_CREDIT_MISSED_DEPOSITS,
      },
      nowMs,
    });

    if (decision.status === "rejected_unverified") {
      await recordUnverifiedClaim(uid, decision.templateId || "unverified", nowMs);
      await writePadiAuditLog({
        db,
        action: "PADI_UNVERIFIED_CLAIM_REJECTED",
        uid,
        txnId: txn?.id || rawTxnId || null,
        details: { category: decision.resolvedCategory, templateId: decision.templateId },
      });
      return {
        ok: true,
        status: "rejected_unverified",
        priority: "P2",
        category: decision.resolvedCategory,
        templateId: decision.templateId,
        message: renderPadiTemplate(decision.templateId, decision.templateVars),
      };
    }

    if (decision.status === "needs_clarification") {
      return {
        ok: true,
        status: "needs_clarification",
        needsClarification: true,
        clarificationChips: CLARIFICATION_CHIPS,
        category: decision.resolvedCategory,
        templateId: decision.templateId,
        message: renderPadiTemplate(decision.templateId, decision.templateVars),
      };
    }

    const disputeRef = db.collection("disputes").doc();
    const actionRes = await executeDisputeAction({
      db,
      decision,
      uid,
      disputeId: disputeRef.id,
      txn,
      verification,
      refundPurchaseFundsCore,
      reverseFailedWithdrawalOnce,
      notifyUserSafe,
      getResendClient,
      getResendFromAddress,
      getPaywakaLogoAttachment,
      walletEnabled,
      logger,
    });

    // If an automated refund/restore errored, fail safe by escalating to admin
    let finalStatus = decision.status;
    let finalTemplateId = decision.templateId;
    let finalVars = decision.templateVars;
    let finalPriority = decision.priority;
    if (decision.action !== "none" && !actionRes.executed && decision.action !== "resend_token") {
      finalStatus = "escalated";
      finalTemplateId = "escalated_ack";
      finalVars = {};
      finalPriority = "P1";
    }

    const renderedMessage = renderPadiTemplate(finalTemplateId, finalVars);
    const now = admin.firestore.FieldValue.serverTimestamp();
    const { weekKey } = getLagosIsoWeekInfo(new Date(nowMs));
    const isTerminal = finalStatus === "auto_resolved" || finalStatus === "escalated";

    await db.runTransaction(async (tx) => {
      tx.set(disputeRef, {
        uid,
        txnId: txn?.id || txn?.tx_ref || rawTxnId || null,
        source,
        category: decision.resolvedCategory,
        classifier: classifier ? sanitizeEvidence(classifier) : null,
        userNote,
        status: finalStatus,
        priority: finalPriority,
        amountNaira: Number(txn?.amount || classifier?.amountNaira || 0),
        serviceName: txn?.category || null,
        evidence: sanitizeEvidence({
          verification: verification?.raw || verification || null,
          vendor: verification?.vendor || null,
          redemptions: verification?.redemptions || null,
          actionResult: actionRes,
          escalateReason: decision.escalateReason || null,
        }),
        outcomeTemplate: finalTemplateId,
        templateVars: finalVars,
        latestMessage: renderedMessage,
        createdAt: now,
        updatedAt: now,
        resolvedAt: finalStatus === "auto_resolved" ? now : null,
        resolvedBy: finalStatus === "auto_resolved" ? "engine" : null,
      });

      const eventsCol = disputeRef.collection("events");
      tx.set(eventsCol.doc(), {
        type: "created",
        actor: uid,
        note: source === "button" ? "Opened from transaction receipt" : `Opened from ${ASSISTANT_NAME} Help`,
        createdAt: now,
      });
      if (classifier) {
        tx.set(eventsCol.doc(), {
          type: "classified",
          actor: "padi-classifier",
          category: decision.resolvedCategory,
          sentiment: classifier.sentiment,
          createdAt: now,
        });
      }
      tx.set(eventsCol.doc(), {
        type: "verified",
        actor: "padi-verifier",
        status: verification?.status || "none",
        createdAt: now,
      });
      tx.set(eventsCol.doc(), {
        type: finalStatus === "escalated" ? "escalated" : "action_taken",
        actor: "padi-dispute-engine",
        action: decision.action,
        message: renderedMessage,
        createdAt: now,
      });

      if (isTerminal) {
        const statsRef = db.collection("dispute_stats").doc(weekKey);
        tx.set(
          statsRef,
          buildStatIncrements({
            category: decision.resolvedCategory,
            status: finalStatus,
            serviceName: txn?.category,
            merchantName: verification?.voucher?.vendorName,
          }),
          { merge: true },
        );
      }
    });

    return {
      ok: true,
      disputeId: disputeRef.id,
      status: finalStatus,
      priority: finalPriority,
      category: decision.resolvedCategory,
      templateId: finalTemplateId,
      message: renderedMessage,
      suggestManualReview:
        decision.resolvedCategory === "wrong_recipient" && finalStatus === "auto_resolved",
    };
  }

  async function recheckPendingDisputesCore() {
    const snap = await db
      .collection("disputes")
      .where("status", "==", "awaiting_provider")
      .limit(50)
      .get();
    if (snap.empty) return { checked: 0, updated: 0 };

    const nowMs = Date.now();
    const { weekKey } = getLagosIsoWeekInfo(new Date(nowMs));
    let updated = 0;

    for (const docSnap of snap.docs) {
      const d = docSnap.data() || {};
      const txn = d.txnId ? await findUserTransaction(d.uid, d.txnId) : null;
      const verification = await runVerifier({
        category: d.category,
        uid: d.uid,
        txn,
        nowMs,
      });
      const decision = evaluateDisputeRules({
        category: d.category,
        classifier: d.classifier || {},
        txn,
        verification,
        recentDisputes7dCount: 0,
        config: {
          autoRefundLimit: AUTO_REFUND_LIMIT,
          autoCreditMissedDeposits: AUTO_CREDIT_MISSED_DEPOSITS,
        },
        nowMs,
      });

      if (decision.status === "awaiting_provider") continue;

      const actionRes = await executeDisputeAction({
        db,
        decision,
        uid: d.uid,
        disputeId: docSnap.id,
        txn,
        verification,
        refundPurchaseFundsCore,
        notifyUserSafe,
        getResendClient,
        getResendFromAddress,
        getPaywakaLogoAttachment,
        logger,
      });

      const renderedMessage = renderPadiTemplate(decision.templateId, decision.templateVars);
      const now = admin.firestore.FieldValue.serverTimestamp();
      await db.runTransaction(async (tx) => {
        tx.update(docSnap.ref, {
          status: decision.status,
          priority: decision.priority,
          outcomeTemplate: decision.templateId,
          templateVars: decision.templateVars,
          latestMessage: renderedMessage,
          evidence: sanitizeEvidence({
            ...(d.evidence || {}),
            recheckVerification: verification?.raw || null,
            actionResult: actionRes,
          }),
          updatedAt: now,
          resolvedAt: decision.status === "auto_resolved" ? now : null,
          resolvedBy: decision.status === "auto_resolved" ? "engine" : null,
        });
        tx.set(docSnap.ref.collection("events").doc(), {
          type: decision.status === "escalated" ? "escalated" : "resolved",
          actor: "padi-recheck-cron",
          message: renderedMessage,
          createdAt: now,
        });
        tx.set(
          db.collection("dispute_stats").doc(weekKey),
          buildStatIncrements({
            category: d.category,
            status: decision.status,
            serviceName: d.serviceName,
          }),
          { merge: true },
        );
      });

      if (decision.status === "auto_resolved" && typeof notifyUserSafe === "function") {
        await notifyUserSafe({
          uid: d.uid,
          title: `${ASSISTANT_NAME} Dispute Update`,
          message: renderedMessage,
          type: "info",
          category: "system",
          link: "/support/disputes",
        }).catch(() => { });
      }
      updated++;
    }

    return { checked: snap.size, updated };
  }

  /**
   * Conversational & Intent Gate for Padi Chat.
   * Answers greetings/FAQs from static public KB, blocks prompt injections,
   * routes feedback safely, requires explicit 1-tap confirmation for security locks,
   * and hands off genuine transaction issues to hardened `openDisputeCore`.
   */
  async function padiChatCore({ uid, data = {} }) {
    if (!uid) {
      throw new HttpsError("unauthenticated", "Authentication required.");
    }

    const walletEnabled = await resolveWalletEnabled();

    await checkAndIncrementDailyRateLimit(
      "padi_chat_rate_limits",
      uid,
      MAX_CHAT_MESSAGES_PER_DAY,
    );

    const message = String(data.message ?? data.userNote ?? "").trim().slice(0, 1000);
    const pickedTxnId = String(data.pickedTxnId || data.txnId || "").trim() || null;
    const paymentRef = String(data.paymentRef || "").trim() || null;
    const rawCategory =
      typeof data.category === "string" && CATEGORY_IDS.includes(data.category)
        ? data.category
        : null;
    const confirmSecurityLock = Boolean(data.confirmSecurityLock);

    if (confirmSecurityLock) {
      return await openDisputeCore({
        uid,
        data: {
          source: "freetext",
          category: "account_security",
          userNote: message || "User confirmed unauthorized account activity",
          confirmSecurityLock: true,
        },
      });
    }

    if (
      pickedTxnId ||
      paymentRef ||
      (rawCategory && rawCategory !== "other" && rawCategory !== "unclassified")
    ) {
      if (rawCategory === "account_security") {
        return {
          ok: true,
          mode: "confirm_security_lock",
          requiresSecurityConfirmation: true,
          pendingNote: message || "Unauthorized account activity",
          category: "account_security",
          message: renderPadiTemplate("security_confirm_prompt"),
        };
      }
      return await openDisputeCore({
        uid,
        data: {
          source: "freetext",
          txnId: pickedTxnId,
          paymentRef,
          category: rawCategory,
          userNote: message,
        },
      });
    }

    const intentRes = await classifyPadiIntent({
      userText: message,
      invokeModelFn,
      logger,
    });

    switch (intentRes.intent) {
      case "greeting_smalltalk": {
        const smalltalkFallback =
          intentRes.smalltalkKind === "thanks"
            ? `You're welcome! Let me know anytime you want info on PayWaka or need me to check a transaction.`
            : intentRes.smalltalkKind === "identity"
              ? walletEnabled
                ? `I'm ${ASSISTANT_NAME}, your PayWaka guide and support assistant! Ask me about PayWaka features, bills, streaks, referrals, or meal vouchers — or report any transaction issue.`
                : `I'm ${ASSISTANT_NAME}, your PayWaka guide and support assistant! Ask me about Meal Vouchers, streaks, referrals, or account security — Naira wallets and bills are coming soon.`
              : walletEnabled
                ? `How far! I'm ${ASSISTANT_NAME}, your PayWaka support buddy. Ask me anything about PayWaka or tell me if a transaction get issue.`
                : `How far! I'm ${ASSISTANT_NAME}, your PayWaka support buddy. Ask me about Meal Vouchers, streaks, referrals, or account safety while wallets are coming soon.`;
        const rawGreeting = walletEnabled ? intentRes.reply : "";
        return {
          ok: true,
          mode: "chat",
          intent: "greeting_smalltalk",
          message: sanitizeConversationalReply(rawGreeting, smalltalkFallback),
          quickChips: getClarificationChips(walletEnabled).slice(0, 4),
          faqItems: getPublicFaqDropdownItems("about_paywaka", { walletEnabled }).slice(0, 5),
        };
      }

      case "product_faq":
      case "account_security_faq": {
        const topic = intentRes.faqTopic || "about_paywaka";
        const staticFaqReply = getStaticFaqReply(topic, { walletEnabled });
        const useOverrideDirectly =
          !walletEnabled && Boolean(WALLET_DISABLED_FAQ_OVERRIDES[topic]);
        return {
          ok: true,
          mode: "chat",
          intent: intentRes.intent,
          faqTopic: topic,
          message: useOverrideDirectly
            ? staticFaqReply
            : sanitizeConversationalReply(intentRes.reply, staticFaqReply),
          quickChips: [],
          faqItems: getPublicFaqDropdownItems(topic, { walletEnabled }),
        };
      }

      case "off_topic_or_injection":
        if (intentRes.isInjection) {
          await writePadiAuditLog({
            db,
            actor: "padi-chat-router",
            action: "PADI_PROMPT_INJECTION_BLOCKED",
            uid,
            details: { snippet: message.slice(0, 120) },
          });
        }
        return {
          ok: true,
          mode: "chat",
          intent: "off_topic_or_injection",
          message: scrubSensitiveOutput(renderPadiTemplate("chat_deflection")),
          quickChips: getClarificationChips(walletEnabled).slice(0, 4),
          faqItems: getPublicFaqDropdownItems("about_paywaka", { walletEnabled }).slice(0, 5),
        };

      case "product_feedback": {
        const fbRes = await submitFeedbackCore({
          uid,
          data: {
            source: "settings",
            note: message,
            platform: "pwa",
          },
        });
        return {
          ok: true,
          mode: "feedback",
          intent: "product_feedback",
          feedbackId: fbRes.feedbackId,
          message: renderPadiTemplate("feedback_ack"),
        };
      }

      case "account_security_active":
        return {
          ok: true,
          mode: "confirm_security_lock",
          intent: "account_security_active",
          requiresSecurityConfirmation: true,
          pendingNote: message,
          category: "account_security",
          message: renderPadiTemplate("security_confirm_prompt"),
        };

      case "transaction_dispute":
        return await openDisputeCore({
          uid,
          data: {
            source: "freetext",
            category: intentRes.disputeCategory || null,
            txnId: intentRes.txnRef || null,
            userNote: message,
          },
        });

      case "needs_clarification":
      default:
        return {
          ok: true,
          mode: "clarify",
          status: "needs_clarification",
          needsClarification: true,
          clarificationChips: getClarificationChips(walletEnabled),
          faqItems: getPublicFaqDropdownItems("about_paywaka", { walletEnabled }).slice(0, 5),
          message: renderPadiTemplate("needs_clarification"),
        };
    }
  }

  /**
   * Sends FCM push notifications strictly to platform admins for verified P0/P1 escalations.
   */
  async function onDisputeEscalatedCore({ disputeId, beforeData, afterData }) {
    if (!afterData || afterData.status !== "escalated") return { notified: 0 };
    if (beforeData && beforeData.status === "escalated") return { notified: 0 };
    if (!["P0", "P1"].includes(afterData.priority)) {
      return { notified: 0, skippedReason: "p2_queued_silently" };
    }

    const [roleAdmins, flagAdmins] = await Promise.all([
      db.collection("users").where("role", "==", "admin").get(),
      db.collection("users").where("isAdmin", "==", true).get(),
    ]);

    const adminUids = new Set([
      ...roleAdmins.docs.map((d) => d.id),
      ...flagAdmins.docs.map((d) => d.id),
    ]);

    const title = `[${afterData.priority || "P2"}] ${ASSISTANT_NAME} Dispute Escalated`;
    const amtText = afterData.amountNaira
      ? ` · ₦${Number(afterData.amountNaira).toLocaleString("en-NG")}`
      : "";
    const body = `${afterData.category || "unclassified"}${amtText}: ${afterData.classifier?.summary || afterData.userNote || "Needs admin review"
      }`.slice(0, 140);

    let notified = 0;
    for (const adminUid of adminUids) {
      await notifyUserSafe({
        uid: adminUid,
        title,
        message: body,
        type: afterData.priority === "P0" ? "alert" : "warning",
        category: "admin",
        details: `Dispute: ${disputeId}`,
        link: "/admin/disputes",
        source: "padi-escalation",
      }).catch(() => { });
      notified++;
    }

    return { notified };
  }

  async function adminResolveDisputeCore({ adminUid, data = {} }) {
    const disputeId = String(data.disputeId || "").trim();
    const outcome = data.outcome === "rejected" ? "rejected" : "resolved_manual";
    const note = String(data.note || "").trim().slice(0, 500);
    const issueRefund = Boolean(data.issueRefund);
    const unlockAccount = Boolean(data.unlockAccount);

    if (!disputeId) {
      throw new HttpsError("invalid-argument", "disputeId is required.");
    }

    const disputeRef = db.collection("disputes").doc(disputeId);
    const snap = await disputeRef.get();
    if (!snap.exists) {
      throw new HttpsError("not-found", "Dispute not found.");
    }
    const d = snap.data() || {};
    const txn = d.txnId ? await findUserTransaction(d.uid, d.txnId) : null;

    if (issueRefund && outcome === "resolved_manual" && txn) {
      const walletEnabled = await resolveWalletEnabled();
      const actionType =
        String(txn.category || "").toLowerCase() === "withdrawal"
          ? "reverse_withdrawal"
          : "refund_bill";
      await executeDisputeAction({
        db,
        decision: { action: actionType, targetTxnId: d.txnId },
        uid: d.uid,
        disputeId,
        txn,
        verification: {},
        refundPurchaseFundsCore,
        reverseFailedWithdrawalOnce,
        notifyUserSafe,
        getResendClient,
        getResendFromAddress,
        getPaywakaLogoAttachment,
        walletEnabled,
        actor: adminUid,
        logger,
      });
    }

    if (unlockAccount && d.uid) {
      await db.collection("users").doc(d.uid).set(
        {
          withdrawalsLocked: false,
          withdrawalsUnlockedBy: adminUid,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }

    const templateId = outcome === "rejected" ? "admin_rejected" : "admin_resolved";
    const message = renderPadiTemplate(templateId, { note });
    const now = admin.firestore.FieldValue.serverTimestamp();
    const { weekKey } = getLagosIsoWeekInfo(new Date());

    await db.runTransaction(async (tx) => {
      tx.update(disputeRef, {
        status: outcome,
        outcomeTemplate: templateId,
        latestMessage: message,
        adminNote: note,
        resolvedBy: adminUid,
        resolvedAt: now,
        updatedAt: now,
      });
      tx.set(disputeRef.collection("events").doc(), {
        type: "resolved",
        actor: adminUid,
        outcome,
        note,
        createdAt: now,
      });
      tx.set(
        db.collection("dispute_stats").doc(weekKey),
        { [`byOutcome.${outcome}`]: admin.firestore.FieldValue.increment(1) },
        { merge: true },
      );
    });

    await writePadiAuditLog({
      db,
      actor: adminUid,
      action: outcome === "rejected" ? "ADMIN_REJECT_DISPUTE" : "ADMIN_RESOLVE_DISPUTE",
      uid: d.uid,
      disputeId,
      txnId: d.txnId || null,
      details: { note, issueRefund, unlockAccount },
    });

    if (typeof notifyUserSafe === "function") {
      await notifyUserSafe({
        uid: d.uid,
        title: `${ASSISTANT_NAME} Dispute Resolved`,
        message,
        type: outcome === "rejected" ? "info" : "success",
        category: "system",
        link: "/support/disputes",
      }).catch(() => { });
    }

    return { ok: true, disputeId, status: outcome, message };
  }

  async function submitFeedbackCore({ uid, data = {} }) {
    if (!uid) {
      throw new HttpsError("unauthenticated", "Authentication required.");
    }

    await checkAndIncrementDailyRateLimit("feedback_rate_limits", uid, MAX_FEEDBACK_PER_DAY);

    const source = ["post_txn", "post_dispute", "settings", "merchant"].includes(data.source)
      ? data.source
      : "settings";
    const rating =
      data.rating === "up" || data.rating === "down"
        ? data.rating
        : Number.isFinite(Number(data.rating)) && Number(data.rating) >= 1 && Number(data.rating) <= 5
          ? Number(data.rating)
          : null;
    const chips = Array.isArray(data.chips)
      ? data.chips.map((c) => String(c).slice(0, 50)).slice(0, 8)
      : [];
    const note = String(data.note || "").trim().slice(0, 1000);
    const txnId = data.txnId ? String(data.txnId).trim() : null;
    const disputeId = data.disputeId ? String(data.disputeId).trim() : null;
    const serviceCategory = data.serviceCategory ? String(data.serviceCategory).trim() : "general";

    const classifier = await classifyFeedback({
      note,
      chips,
      source,
      invokeModelFn,
      logger,
    });

    const fbRef = db.collection("feedback").doc();
    const { weekKey } = getLagosIsoWeekInfo(new Date());
    const now = admin.firestore.FieldValue.serverTimestamp();

    await db.runTransaction(async (tx) => {
      tx.set(fbRef, {
        uid,
        source,
        rating,
        chips,
        note,
        txnId,
        disputeId,
        serviceCategory,
        classifier,
        status: "new",
        appVersion: data.appVersion ? String(data.appVersion).slice(0, 32) : null,
        platform: ["pwa", "android", "ios"].includes(data.platform) ? data.platform : "pwa",
        createdAt: now,
        updatedAt: now,
      });

      const statsUpdates = {
        totalFeedback: admin.firestore.FieldValue.increment(1),
        [`byType.${classifier.type}`]: admin.firestore.FieldValue.increment(1),
        [`byArea.${classifier.area}`]: admin.firestore.FieldValue.increment(1),
        [`byTheme.${classifier.themeKey}`]: admin.firestore.FieldValue.increment(1),
      };
      if (source === "merchant") {
        statsUpdates.merchantFeedbackCount = admin.firestore.FieldValue.increment(1);
      }
      if (rating === "up" || rating === "down") {
        const safeSvc = String(serviceCategory || classifier.area || "general")
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, "_");
        statsUpdates[`serviceRatings.${safeSvc}.${rating}`] =
          admin.firestore.FieldValue.increment(1);
      }
      if (source === "post_dispute" && typeof rating === "number") {
        statsUpdates.postDisputeRatingSum = admin.firestore.FieldValue.increment(rating);
        statsUpdates.postDisputeRatingCount = admin.firestore.FieldValue.increment(1);
      }

      tx.set(db.collection("feedback_stats").doc(weekKey), statsUpdates, { merge: true });

      if (source === "post_txn" || source === "post_dispute") {
        tx.set(
          db.collection("users").doc(uid),
          { lastFeedbackPromptAt: now },
          { merge: true },
        );
      }
    });

    return {
      ok: true,
      feedbackId: fbRef.id,
      suggestDispute: Boolean(classifier.money_issue),
    };
  }

  async function adminUpdateFeedbackStatusCore({ adminUid, data = {} }) {
    const allowedStatuses = ["new", "reviewed", "planned", "shipped", "wont_do"];
    const status = allowedStatuses.includes(data.status) ? data.status : null;
    if (!status) {
      throw new HttpsError("invalid-argument", "Invalid feedback status.");
    }

    const themeKey = data.themeKey ? String(data.themeKey).trim() : null;
    const feedbackId = data.feedbackId ? String(data.feedbackId).trim() : null;
    const shippedMessage = String(data.shippedMessage || "").trim().slice(0, 140);

    let targets = [];
    if (themeKey) {
      const snap = await db
        .collection("feedback")
        .where("classifier.themeKey", "==", themeKey)
        .get();
      targets = snap.docs;
    } else if (feedbackId) {
      const docSnap = await db.collection("feedback").doc(feedbackId).get();
      if (docSnap.exists) targets = [docSnap];
    }

    if (targets.length === 0) {
      return { ok: true, updated: 0, notifiedUsers: 0 };
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    const batch = db.batch();
    const uidsToNotify = new Set();

    targets.forEach((docSnap) => {
      const d = docSnap.data() || {};
      if (status === "shipped" && d.status !== "shipped" && d.uid) {
        uidsToNotify.add(d.uid);
      }
      batch.update(docSnap.ref, {
        status,
        updatedBy: adminUid,
        updatedAt: now,
      });
    });
    await batch.commit();

    if (status === "shipped" && uidsToNotify.size > 0 && typeof notifyUserSafe === "function") {
      const featureTitle =
        shippedMessage ||
        targets[0]?.data()?.classifier?.summary ||
        "Your requested improvement is now live on PayWaka!";
      await Promise.allSettled(
        [...uidsToNotify].map((targetUid) =>
          notifyUserSafe({
            uid: targetUid,
            title: "You asked for this, it's live now",
            message: featureTitle,
            type: "success",
            category: "system",
            link: "/dashboard",
            source: "padi-feedback-loop",
          }),
        ),
      );
    }

    return { ok: true, updated: targets.length, notifiedUsers: uidsToNotify.size };
  }

  async function weeklyDisputeReportCore({ targetWeekKey = null } = {}) {
    const weekKey = targetWeekKey || getPreviousLagosIsoWeekKey(new Date());
    const [dSnap, fSnap, fbDocsSnap] = await Promise.all([
      db.collection("dispute_stats").doc(weekKey).get(),
      db.collection("feedback_stats").doc(weekKey).get(),
      db.collection("feedback").orderBy("createdAt", "desc").limit(200).get(),
    ]);

    const dStats = dSnap.exists ? dSnap.data() || {} : {};
    const fStats = fSnap.exists ? fSnap.data() || {} : {};

    const totalDisputes = Number(dStats.totalDisputes || 0);
    const autoResolvedCount = Number(dStats.byOutcome?.auto_resolved || 0);
    const autoResolveRatePct =
      totalDisputes > 0 ? Math.round((autoResolvedCount / totalDisputes) * 100) : 0;

    const topCategories = Object.entries(dStats.byCategory || {})
      .map(([category, count]) => ({ category, count: Number(count || 0) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const topFailingServices = Object.entries(dStats.byService || {})
      .map(([service, count]) => ({ service, count: Number(count || 0) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const voucherIssuesByMerchant = Object.entries(dStats.byMerchant || {})
      .map(([merchant, count]) => ({ merchant, count: Number(count || 0) }))
      .sort((a, b) => b.count - a.count);

    const exampleByTheme = {};
    fbDocsSnap.docs.forEach((docSnap) => {
      const fd = docSnap.data() || {};
      const tk = fd.classifier?.themeKey;
      if (tk && !exampleByTheme[tk]) {
        exampleByTheme[tk] = fd.note || fd.classifier?.summary || "";
      }
    });

    const topThemes = Object.entries(fStats.byTheme || {})
      .map(([themeKey, count]) => ({
        themeKey,
        count: Number(count || 0),
        exampleNote: exampleByTheme[themeKey] || "",
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const flaggedServices = Object.entries(fStats.serviceRatings || {})
      .map(([service, counts]) => {
        const up = Number(counts?.up || 0);
        const down = Number(counts?.down || 0);
        const total = up + down;
        const downRatePct = total > 0 ? Math.round((down / total) * 100) : 0;
        return { service, up, down, total, downRatePct };
      })
      .filter((s) => s.total > 0 && s.downRatePct > 20);

    const ratingCount = Number(fStats.postDisputeRatingCount || 0);
    const avgSatisfaction =
      ratingCount > 0
        ? Number((Number(fStats.postDisputeRatingSum || 0) / ratingCount).toFixed(2))
        : null;

    const html = getPadiWeeklyDigestEmailHtml({
      weekKey,
      totalDisputes,
      autoResolvedCount,
      autoResolveRatePct,
      medianResolutionMinutes: 0,
      topCategories,
      topFailingServices,
      voucherIssuesByMerchant,
      topThemes,
      flaggedServices,
      avgSatisfaction,
      merchantFeedbackCount: Number(fStats.merchantFeedbackCount || 0),
    });

    const resend = typeof getResendClient === "function" ? getResendClient() : null;
    if (resend) {
      await resend.emails.send({
        from: getResendFromAddress(),
        to: ADMIN_REPORT_EMAIL,
        subject: `${ASSISTANT_NAME} Weekly Report (${weekKey}) — PayWaka`,
        html,
        attachments:
          typeof getPaywakaLogoAttachment === "function" ? [getPaywakaLogoAttachment()] : [],
      });
    }

    return {
      ok: true,
      weekKey,
      sentTo: ADMIN_REPORT_EMAIL,
      emailSent: Boolean(resend),
      totalDisputes,
      autoResolveRatePct,
      topThemesCount: topThemes.length,
      flaggedServices,
    };
  }

  async function adminListDisputesCore({ statusFilter = "all", limitCount = 50 } = {}) {
    let q = db.collection("disputes").orderBy("createdAt", "desc").limit(limitCount);
    if (statusFilter && statusFilter !== "all") {
      q = db
        .collection("disputes")
        .where("status", "==", statusFilter)
        .orderBy("createdAt", "desc")
        .limit(limitCount);
    }
    const snap = await q.get();
    const priorityRank = { P0: 0, P1: 1, P2: 2 };
    const items = snap.docs
      .map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          ...data,
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => {
        const pa = priorityRank[a.priority] ?? 9;
        const pb = priorityRank[b.priority] ?? 9;
        if (pa !== pb) return pa - pb;
        return a.createdAtMs - b.createdAtMs;
      });
    return { ok: true, items };
  }

  async function adminListFeedbackCore({ limitCount = 200 } = {}) {
    const snap = await db
      .collection("feedback")
      .orderBy("createdAt", "desc")
      .limit(limitCount)
      .get();
    const items = snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        ...data,
        createdAtMs: toMillis(data.createdAt),
      };
    });
    return { ok: true, items };
  }

  return {
    padiChatCore,
    openDisputeCore,
    recheckPendingDisputesCore,
    onDisputeEscalatedCore,
    adminResolveDisputeCore,
    submitFeedbackCore,
    adminUpdateFeedbackStatusCore,
    weeklyDisputeReportCore,
    adminListDisputesCore,
    adminListFeedbackCore,
  };
}
