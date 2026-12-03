import admin from "firebase-admin";
import { getPadiTokenResendEmailHtml } from "../emailTemplates.js";
import { ASSISTANT_NAME } from "./config.js";

/**
 * Writes an append-only audit log entry with actor = "padi-dispute-engine" (or admin uid).
 */
export async function writePadiAuditLog({
  db,
  actor = "padi-dispute-engine",
  action,
  uid,
  disputeId,
  txnId = null,
  details = {},
}) {
  if (!db) return;
  await db
    .collection("admin_audit_logs")
    .add({
      actor,
      action,
      uid: uid || null,
      disputeId: disputeId || null,
      txnId: txnId || null,
      details,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    })
    .catch(() => { });
}

const WALLET_FINANCIAL_ACTIONS = new Set([
  "refund_bill",
  "refund_duplicate_bill",
  "reverse_withdrawal",
]);

/**
 * Executes idempotent dispute actions strictly through PayWaka's existing
 * balance/voucher/security primitives. Never mutates balances directly outside atomic transactions.
 */
export async function executeDisputeAction({
  db,
  decision,
  uid,
  disputeId,
  txn = null,
  verification = {},
  refundPurchaseFundsCore,
  reverseFailedWithdrawalOnce = null,
  notifyUserSafe,
  getResendClient,
  getResendFromAddress,
  getPaywakaLogoAttachment,
  walletEnabled = true,
  actor = "padi-dispute-engine",
  logger = console,
}) {
  const action = decision?.action || "none";
  if (action === "none") {
    return { executed: false, action: "none" };
  }

  if (walletEnabled === false && WALLET_FINANCIAL_ACTIONS.has(action)) {
    return {
      executed: false,
      action,
      blockedByWalletDisabled: true,
      reason: "WALLET_NOT_LIVE",
    };
  }

  const now = admin.firestore.FieldValue.serverTimestamp();

  if (action === "freeze_account") {
    await db.collection("users").doc(uid).set(
      {
        withdrawalsLocked: true,
        withdrawalsLockedAt: now,
        withdrawalsLockedReason: "padi_account_security",
        updatedAt: now,
      },
      { merge: true },
    );
    await writePadiAuditLog({
      db,
      actor,
      action: "PADI_FREEZE_OUTGOING_TRANSACTIONS",
      uid,
      disputeId,
      details: { reason: decision.escalateReason || "fraud_signals_detected" },
    });
    return { executed: true, action };
  }

  if (action === "refund_bill" || action === "refund_duplicate_bill") {
    const targetRef = String(
      decision.targetTxnId || txn?.tx_ref || txn?.reference || txn?.id || "",
    ).trim();
    if (!targetRef || typeof refundPurchaseFundsCore !== "function") {
      return { executed: false, action, error: "Missing transaction reference or refund core" };
    }

    const owedRef = db.collection("owed_refunds").doc(targetRef);
    try {
      await refundPurchaseFundsCore({
        uid,
        requestId: targetRef,
        category: txn?.category || "Utility",
        ckResult: verification?.raw || {},
        failureReasonStr: `${ASSISTANT_NAME} automated dispute refund (dispute ${disputeId})`,
        isReversal: false,
      });

      await owedRef.set(
        {
          txnId: targetRef,
          uid,
          disputeId,
          amountNaira: Number(txn?.amount || 0),
          status: "SETTLED",
          actor,
          settledAt: now,
          updatedAt: now,
        },
        { merge: true },
      );

      await writePadiAuditLog({
        db,
        actor,
        action: "PADI_AUTO_REFUND_BILL",
        uid,
        disputeId,
        txnId: targetRef,
        details: { amountNaira: Number(txn?.amount || 0) },
      });

      return { executed: true, action, refundRef: targetRef };
    } catch (err) {
      logger?.error?.(`[${ASSISTANT_NAME} Actions] Bill refund failed for ${targetRef}:`, err?.message || err);
      await owedRef
        .set(
          {
            txnId: targetRef,
            uid,
            disputeId,
            amountNaira: Number(txn?.amount || 0),
            status: "PENDING_MANUAL",
            error: err?.message || String(err),
            actor,
            updatedAt: now,
          },
          { merge: true },
        )
        .catch(() => { });
      return { executed: false, action, error: err?.message || String(err) };
    }
  }

  if (action === "reverse_withdrawal") {
    const targetRef = String(txn?.tx_ref || txn?.reference || txn?.id || "").trim();
    if (!targetRef) {
      return { executed: false, action, error: "Missing withdrawal reference" };
    }

    const owedRef = db.collection("owed_refunds").doc(targetRef);

    if (typeof reverseFailedWithdrawalOnce === "function") {
      const revOutcome = await reverseFailedWithdrawalOnce({
        uid,
        reference: targetRef,
        failureReason: `Reversed by ${ASSISTANT_NAME} dispute triage (${disputeId})`,
        source: "padi_dispute",
        skipNotify: false,
      });
      const refundedNow = Boolean(revOutcome?.refundedNow);
      if (refundedNow) {
        await owedRef.set(
          {
            txnId: targetRef,
            uid,
            disputeId,
            amountNaira: Number(revOutcome?.refundNaira || txn?.totalDebit || txn?.amount || 0),
            status: "SETTLED",
            actor,
            settledAt: now,
          },
          { merge: true },
        );
        await writePadiAuditLog({
          db,
          actor,
          action: "PADI_AUTO_REVERSE_WITHDRAWAL",
          uid,
          disputeId,
          txnId: targetRef,
          details: { delegated: true, refundNaira: Number(revOutcome?.refundNaira || 0) },
        });
      }
      return {
        executed: refundedNow,
        action,
        refundRef: targetRef,
        delegated: true,
        alreadyTerminal: Boolean(revOutcome?.alreadyTerminal),
      };
    }

    const userRef = db.collection("users").doc(uid);
    const userTxRef = userRef.collection("Transactions").doc(targetRef);
    const upperTxRef = db.collection("Transactions").doc(targetRef);
    const lowerTxRef = db.collection("transactions").doc(targetRef);

    let reversedNow = false;
    await db.runTransaction(async (tx) => {
      const txSnap = await tx.get(userTxRef);
      const txData = txSnap.exists ? txSnap.data() || {} : txn || {};
      if (txData.refunded === true) {
        return;
      }

      const totalDebitNaira = Number(
        txData.totalDebit || Number(txData.amount || 0) + Number(txData.fee || 0),
      );
      const totalDebitKobo = Number(
        txData.totalDebitKobo || Math.round(totalDebitNaira * 100),
      );
      if (totalDebitKobo <= 0) return;

      tx.update(userRef, {
        walletBalance: admin.firestore.FieldValue.increment(totalDebitNaira),
        walletBalanceKobo: admin.firestore.FieldValue.increment(totalDebitKobo),
        updatedAt: now,
      });

      const patch = {
        status: "FAILED",
        refunded: true,
        failureReason: `Reversed by ${ASSISTANT_NAME} dispute triage (${disputeId})`,
        updatedAt: now,
      };
      tx.set(userTxRef, patch, { merge: true });
      tx.set(upperTxRef, patch, { merge: true });
      tx.set(lowerTxRef, patch, { merge: true });
      tx.set(
        owedRef,
        {
          txnId: targetRef,
          uid,
          disputeId,
          amountNaira: totalDebitNaira,
          status: "SETTLED",
          actor,
          settledAt: now,
        },
        { merge: true },
      );
      reversedNow = true;
    });

    if (reversedNow) {
      await writePadiAuditLog({
        db,
        actor,
        action: "PADI_AUTO_REVERSE_WITHDRAWAL",
        uid,
        disputeId,
        txnId: targetRef,
      });
    }

    return { executed: reversedNow, action, refundRef: targetRef };
  }

  if (action === "resend_token") {
    const token = decision?.templateVars?.token || verification?.token || "";
    const meterNo = decision?.templateVars?.meterNo || txn?.meterNo || txn?.customerId || "";
    if (!token) return { executed: false, action, error: "No token available" };

    if (typeof notifyUserSafe === "function") {
      await notifyUserSafe({
        uid,
        title: `Electricity Token Re-sent by ${ASSISTANT_NAME}`,
        message: `Your electricity token${meterNo ? ` for ${meterNo}` : ""} is ${token}.`,
        type: "success",
        category: "bill",
        details: `Token: ${token}`,
        link: txn?.tx_ref ? `/Receipts/${txn.tx_ref}/${uid}` : "/billhistory",
      }).catch(() => { });
    }

    try {
      const userSnap = await db.collection("users").doc(uid).get();
      const uData = userSnap.exists ? userSnap.data() || {} : {};
      const email = uData.userEmail || uData.email || "";
      const resend = typeof getResendClient === "function" ? getResendClient() : null;
      if (resend && email) {
        await resend.emails.send({
          from: getResendFromAddress(),
          to: email,
          subject: `Your PayWaka Electricity Token (${ASSISTANT_NAME} Support)`,
          html: getPadiTokenResendEmailHtml({
            displayName: uData.firstName || uData.userName || "PayWaka Member",
            token,
            meterNo,
            disco: txn?.company || txn?.provider || "Electricity",
            amountNaira: Number(txn?.amount || 0),
            reference: txn?.tx_ref || "",
          }),
          attachments: typeof getPaywakaLogoAttachment === "function" ? [getPaywakaLogoAttachment()] : [],
        });
      }
    } catch (emailErr) {
      logger?.warn?.(`[${ASSISTANT_NAME} Actions] Token email skipped/failed:`, emailErr?.message || emailErr);
    }

    await writePadiAuditLog({
      db,
      actor,
      action: "PADI_RESEND_ELECTRICITY_TOKEN",
      uid,
      disputeId,
      txnId: txn?.tx_ref || null,
    });

    return { executed: true, action };
  }

  if (action === "restore_voucher") {
    const voucherId = String(verification?.voucher?.id || txn?.id || "").trim();
    if (!voucherId) return { executed: false, action, error: "Missing voucherId" };

    // Confirm zero completed redemptions exist outside transaction before restoring
    const redSnap = await db
      .collection("meal_redemptions")
      .where("voucherId", "==", voucherId)
      .get();
    const hasCompletedRedemption = redSnap.docs.some(
      (d) => String(d.data()?.status || "").toLowerCase() === "completed",
    );
    if (hasCompletedRedemption) {
      return { executed: false, action, error: "Completed redemption already exists" };
    }

    const voucherRef = db.collection("meal_vouchers").doc(voucherId);
    let restored = false;
    await db.runTransaction(async (tx) => {
      const vSnap = await tx.get(voucherRef);
      if (!vSnap.exists) return;
      const vData = vSnap.data() || {};
      const st = String(vData.status || "").toLowerCase();
      if (!["redeemed", "used"].includes(st)) return;

      tx.update(voucherRef, {
        status: "active",
        redeemedAt: null,
        redemptionId: null,
        restoredByPadiAt: now,
        restoredByDisputeId: disputeId,
        updatedAt: now,
      });

      const claimOfferKey = vData.offerId || vData.campaignId;
      if (vData.userId && claimOfferKey) {
        tx.set(
          db
            .collection("users")
            .doc(vData.userId)
            .collection("mealClaims")
            .doc(claimOfferKey),
          {
            activeVoucherId: voucherId,
            updatedAt: now,
          },
          { merge: true },
        );
      }
      restored = true;
    });

    if (restored) {
      await writePadiAuditLog({
        db,
        actor,
        action: "PADI_RESTORE_MEAL_VOUCHER",
        uid,
        disputeId,
        txnId: voucherId,
      });
    }

    return { executed: restored, action, voucherId };
  }

  return { executed: false, action };
}
