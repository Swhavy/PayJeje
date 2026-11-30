import { getCategoryConfig } from "./categories.js";
import { AUTO_REFUND_LIMIT } from "./config.js";

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "string" || typeof ts === "number") {
    const ms = Date.parse(String(ts));
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

function formatNairaShort(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

/**
 * Pure deterministic Padi Dispute Rules Engine.
 * Zero I/O, zero LLM calls — every money action, status, priority, and template
 * is decided strictly from verified provider + Firestore evidence.
 * Fail-closed: missing or unverified claims deflect cleanly and NEVER auto-escalate.
 */
export function evaluateDisputeRules({
  category,
  classifier = {},
  txn = null,
  verification = {},
  userRequestedManualReview = false,
  config = {},
  nowMs = Date.now(),
}) {
  const autoRefundLimit = Number(config.autoRefundLimit ?? AUTO_REFUND_LIMIT);
  const autoCreditMissedDeposits = Boolean(config.autoCreditMissedDeposits);

  const amount = Number(txn?.amount ?? classifier?.amountNaira ?? 0);
  const reference = String(txn?.tx_ref || txn?.reference || txn?.id || "").trim();
  const sentiment = classifier?.sentiment || "calm";
  const basePriority = amount > autoRefundLimit || sentiment === "angry" ? "P1" : "P2";

  // 1. Global Security Override: confirmed active fraud signals lock account & escalate P0
  if (classifier?.fraudSignals === true || category === "account_security") {
    return {
      resolvedCategory: "account_security",
      action: "freeze_account",
      status: "escalated",
      priority: "P0",
      templateId: "security_locked",
      templateVars: {},
      escalateReason: "fraud_signals_detected",
    };
  }

  const catConfig = getCategoryConfig(category);
  const createdMs = toMillis(txn?.createdAt || txn?.created_at);
  const slaMs = Number(catConfig.slaMinutes || 60) * 60 * 1000;
  const slaElapsed = Boolean(createdMs && nowMs - createdMs > slaMs);

  // 2. Evidence Gate: require a verified user-owned transaction except where specialized
  //    lookups (deposit ref / meal voucher / clarification) apply.
  const allowsNoTxnLookup = [
    "deposit_not_credited",
    "voucher_not_honoured",
    "voucher_rejected",
    "voucher_double_redeemed",
    "other",
    "unclassified",
  ].includes(catConfig.id);

  if (!txn && !allowsNoTxnLookup) {
    return {
      resolvedCategory: catConfig.id,
      action: "none",
      status: "rejected_unverified",
      priority: "P2",
      templateId: "no_matching_transaction",
      templateVars: {},
      escalateReason: null,
    };
  }

  switch (catConfig.id) {
    case "vtu_not_delivered": {
      if (verification?.status === "failed") {
        if (txn?.refunded === true) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "auto_resolved",
            priority: "P2",
            templateId: "refunded",
            templateVars: { amountText: formatNairaShort(amount), reference },
            escalateReason: null,
          };
        }
        if (amount > autoRefundLimit) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "escalated",
            priority: "P1",
            templateId: "escalated_ack",
            templateVars: {},
            escalateReason: "above_auto_refund_limit",
          };
        }
        return {
          resolvedCategory: catConfig.id,
          action: "refund_bill",
          status: "auto_resolved",
          priority: "P2",
          templateId: "refunded",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }
      if (verification?.status === "success") {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "delivered",
          templateVars: {
            providerRef: verification.providerRef || reference || "N/A",
            serviceLabel: String(txn?.category || "airtime/data").toLowerCase(),
          },
          escalateReason: null,
        };
      }
      if (
        (verification?.status === "pending" || verification?.status === "unknown") &&
        !slaElapsed
      ) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "awaiting_provider",
          priority: "P2",
          templateId: "processing",
          templateVars: {
            etaText: `up to ${catConfig.slaMinutes} minutes`,
            reference,
          },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: basePriority,
        templateId: "escalated_ack",
        templateVars: {},
        escalateReason: verification?.status === "pending" ? "sla_exceeded" : "provider_unknown",
      };
    }

    case "electricity_token_missing": {
      const token = verification?.token || txn?.tokenPin || txn?.token || "";
      if (verification?.status === "success" && token) {
        return {
          resolvedCategory: catConfig.id,
          action: "resend_token",
          status: "auto_resolved",
          priority: "P2",
          templateId: "token_resent",
          templateVars: {
            token,
            meterNo: txn?.meterNo || txn?.customerId || "",
            units: verification?.units || txn?.units || "",
          },
          escalateReason: null,
        };
      }
      if (verification?.status === "success" && !token) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "escalated",
          priority: "P1",
          templateId: "escalated_ack",
          templateVars: {},
          escalateReason: "success_missing_token",
        };
      }
      if (verification?.status === "failed") {
        if (txn?.refunded === true) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "auto_resolved",
            priority: "P2",
            templateId: "refunded",
            templateVars: { amountText: formatNairaShort(amount), reference },
            escalateReason: null,
          };
        }
        if (amount > autoRefundLimit) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "escalated",
            priority: "P1",
            templateId: "escalated_ack",
            templateVars: {},
            escalateReason: "above_auto_refund_limit",
          };
        }
        return {
          resolvedCategory: catConfig.id,
          action: "refund_bill",
          status: "auto_resolved",
          priority: "P2",
          templateId: "refunded",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }
      if (
        (verification?.status === "pending" || verification?.status === "unknown") &&
        !slaElapsed
      ) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "awaiting_provider",
          priority: "P2",
          templateId: "processing",
          templateVars: { etaText: "within 2 hours", reference },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: basePriority,
        templateId: "escalated_ack",
        templateVars: {},
        escalateReason: verification?.status === "pending" ? "sla_exceeded" : "provider_unknown",
      };
    }

    case "cable_not_activated": {
      if (verification?.status === "success") {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "cable_activated",
          templateVars: {
            providerRef: verification.providerRef || reference || "N/A",
            smartCardNo: txn?.smartCardNo || txn?.customerId || "",
          },
          escalateReason: null,
        };
      }
      if (verification?.status === "failed") {
        if (txn?.refunded === true) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "auto_resolved",
            priority: "P2",
            templateId: "refunded",
            templateVars: { amountText: formatNairaShort(amount), reference },
            escalateReason: null,
          };
        }
        if (amount > autoRefundLimit) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "escalated",
            priority: "P1",
            templateId: "escalated_ack",
            templateVars: {},
            escalateReason: "above_auto_refund_limit",
          };
        }
        return {
          resolvedCategory: catConfig.id,
          action: "refund_bill",
          status: "auto_resolved",
          priority: "P2",
          templateId: "refunded",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }
      if (
        (verification?.status === "pending" || verification?.status === "unknown") &&
        !slaElapsed
      ) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "awaiting_provider",
          priority: "P2",
          templateId: "processing",
          templateVars: { etaText: "within 1 hour", reference },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: basePriority,
        templateId: "escalated_ack",
        templateVars: {},
        escalateReason: verification?.status === "pending" ? "sla_exceeded" : "provider_unknown",
      };
    }

    case "double_charge": {
      const debits = Array.isArray(verification?.duplicateDebits)
        ? verification.duplicateDebits
        : [];
      if (verification?.status === "single_debit" || debits.length < 2) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "no_duplicate_found",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }

      const successes = debits.filter((d) =>
        ["success", "completed", "successful"].includes(String(d.providerStatus).toLowerCase()),
      );
      const failedUnrefunded = debits.filter(
        (d) =>
          ["failed", "cancelled"].includes(String(d.providerStatus).toLowerCase()) &&
          d.txn?.refunded !== true,
      );

      if (debits.length >= 2 && successes.length === 1 && failedUnrefunded.length === 1) {
        const dupTxn = failedUnrefunded[0].txn;
        const dupAmount = Number(dupTxn?.amount || amount || 0);
        if (dupAmount > autoRefundLimit) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "escalated",
            priority: "P1",
            templateId: "escalated_ack",
            templateVars: {},
            escalateReason: "above_auto_refund_limit",
          };
        }
        return {
          resolvedCategory: catConfig.id,
          action: "refund_duplicate_bill",
          targetTxnId: dupTxn?.tx_ref || dupTxn?.id || reference,
          status: "auto_resolved",
          priority: "P2",
          templateId: "refunded",
          templateVars: {
            amountText: formatNairaShort(dupAmount),
            reference: dupTxn?.tx_ref || reference,
          },
          escalateReason: null,
        };
      }

      if (debits.length >= 2 && successes.length === 1 && failedUnrefunded.length === 0) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "refunded",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }

      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: "P1",
        templateId: "escalated_ack",
        templateVars: {},
        escalateReason:
          successes.length >= 2
            ? "double_charge_both_delivered"
            : "double_charge_ambiguous",
      };
    }

    case "wrong_recipient": {
      if (userRequestedManualReview) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "escalated",
          priority: "P2",
          templateId: "escalated_ack",
          templateVars: {},
          escalateReason: "user_requested_manual_review",
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "auto_resolved",
        priority: "P2",
        templateId: "wrong_recipient_policy",
        templateVars: {},
        escalateReason: null,
      };
    }

    case "deposit_not_credited": {
      if (verification?.status === "not_found" || verification?.status === "failed") {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "not_received_by_us",
          templateVars: { reference },
          escalateReason: null,
        };
      }
      if (verification?.status === "success" && verification?.alreadyCredited === true) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "already_credited",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }
      if (verification?.status === "success" && !verification?.alreadyCredited) {
        const exactMatch =
          String(verification.currency || "").toUpperCase() === "NGN" &&
          Number(verification.amount || 0) > 0 &&
          (!amount || Number(verification.amount) === amount);
        if (autoCreditMissedDeposits && exactMatch) {
          return {
            resolvedCategory: catConfig.id,
            action: "credit_missed_deposit",
            status: "auto_resolved",
            priority: "P2",
            templateId: "already_credited",
            templateVars: {
              amountText: formatNairaShort(verification.amount),
              reference,
            },
            escalateReason: null,
          };
        }
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "escalated",
          priority: "P1",
          templateId: "escalated_ack",
          templateVars: {},
          escalateReason: "deposit_settled_not_credited",
        };
      }
      if (!txn || txn._lookupOnly) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "rejected_unverified",
          priority: "P2",
          templateId: "deposit_ref_unverifiable",
          templateVars: { reference },
          escalateReason: null,
        };
      }
      if (!slaElapsed) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "awaiting_provider",
          priority: "P2",
          templateId: "processing",
          templateVars: { etaText: "within 1 hour", reference },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: basePriority,
        templateId: "escalated_ack",
        templateVars: {},
        escalateReason: "deposit_verification_unknown",
      };
    }

    case "withdrawal_pending": {
      if (verification?.status === "success") {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "sent_to_bank",
          templateVars: {
            amountText: formatNairaShort(amount),
            reference: verification.providerRef || reference,
            sessionId: verification.sessionId || "",
          },
          escalateReason: null,
        };
      }
      if (verification?.status === "failed") {
        if (verification?.reversalExists) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "auto_resolved",
            priority: "P2",
            templateId: "reversed",
            templateVars: { amountText: formatNairaShort(amount), reference },
            escalateReason: null,
          };
        }
        if (amount > autoRefundLimit) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "escalated",
            priority: "P1",
            templateId: "escalated_ack",
            templateVars: {},
            escalateReason: "above_auto_refund_limit",
          };
        }
        return {
          resolvedCategory: catConfig.id,
          action: "reverse_withdrawal",
          status: "auto_resolved",
          priority: "P2",
          templateId: "reversed",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }
      if (
        (verification?.status === "pending" || verification?.status === "unknown") &&
        !slaElapsed
      ) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "awaiting_provider",
          priority: "P2",
          templateId: "processing",
          templateVars: { etaText: "within 24 hours", reference },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: "P1",
        templateId: "escalated_ack",
        templateVars: {},
        escalateReason: verification?.status === "pending" ? "sla_exceeded" : "provider_unknown",
      };
    }

    case "withdrawal_failed": {
      if (verification?.reversalExists) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "reversed",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }
      if (verification?.status === "failed") {
        if (amount > autoRefundLimit) {
          return {
            resolvedCategory: catConfig.id,
            action: "none",
            status: "escalated",
            priority: "P1",
            templateId: "escalated_ack",
            templateVars: {},
            escalateReason: "above_auto_refund_limit",
          };
        }
        return {
          resolvedCategory: catConfig.id,
          action: "reverse_withdrawal",
          status: "auto_resolved",
          priority: "P2",
          templateId: "reversed",
          templateVars: { amountText: formatNairaShort(amount), reference },
          escalateReason: null,
        };
      }
      if (verification?.status === "success") {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "sent_to_bank",
          templateVars: {
            amountText: formatNairaShort(amount),
            reference: verification.providerRef || reference,
            sessionId: verification.sessionId || "",
          },
          escalateReason: null,
        };
      }
      if (
        (verification?.status === "pending" || verification?.status === "unknown") &&
        !slaElapsed
      ) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "awaiting_provider",
          priority: "P2",
          templateId: "processing",
          templateVars: { etaText: "within 24 hours", reference },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: "P1",
        templateId: "escalated_ack",
        templateVars: {},
        escalateReason: "withdrawal_status_unknown",
      };
    }

    case "voucher_not_honoured": {
      if (verification?.status !== "verified" || !verification?.voucher) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "rejected_unverified",
          priority: "P2",
          templateId: "voucher_not_found",
          templateVars: {},
          escalateReason: null,
        };
      }
      if (verification?.expired === true) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "voucher_expired",
          templateVars: { voucherCode: verification.voucher.voucherCode || "" },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: "P1",
        templateId: "voucher_honour_escalated",
        templateVars: {
          vendorName: verification?.voucher?.vendorName || "the merchant",
        },
        escalateReason: "merchant_voucher_not_honoured",
      };
    }

    case "voucher_rejected": {
      if (verification?.status !== "verified" || !verification?.voucher) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "rejected_unverified",
          priority: "P2",
          templateId: "voucher_not_found",
          templateVars: {},
          escalateReason: null,
        };
      }
      if (verification?.expired === true) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "voucher_expired",
          templateVars: { voucherCode: verification.voucher.voucherCode || "" },
          escalateReason: null,
        };
      }
      if (verification?.voucherStatus === "active" && !verification?.expired) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "voucher_still_valid",
          templateVars: {
            voucherCode: verification?.voucher?.voucherCode || "",
            expiresText: verification?.voucher?.expiresAtIso || "",
          },
          escalateReason: null,
        };
      }
      if (
        verification?.voucherStatus === "used_without_redemption" &&
        !verification?.expired &&
        !verification?.conflictingRecords
      ) {
        return {
          resolvedCategory: catConfig.id,
          action: "restore_voucher",
          status: "auto_resolved",
          priority: "P2",
          templateId: "voucher_restored",
          templateVars: {
            voucherCode: verification?.voucher?.voucherCode || "",
          },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: "P2",
        templateId: "escalated_merchant",
        templateVars: {
          vendorName: verification?.voucher?.vendorName || "the merchant",
        },
        escalateReason: verification?.expired
          ? "voucher_expired"
          : verification?.vendorActive === false
            ? "vendor_inactive"
            : "voucher_records_conflict",
      };
    }

    case "voucher_double_redeemed": {
      if (verification?.status !== "verified" || !verification?.voucher) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "rejected_unverified",
          priority: "P2",
          templateId: "voucher_not_found",
          templateVars: {},
          escalateReason: null,
        };
      }
      if (
        Number(verification?.redemptionCount || 0) < 2 &&
        verification?.voucherStatus !== "double_redeemed"
      ) {
        return {
          resolvedCategory: catConfig.id,
          action: "none",
          status: "auto_resolved",
          priority: "P2",
          templateId: "voucher_not_double_redeemed",
          templateVars: { voucherCode: verification.voucher.voucherCode || "" },
          escalateReason: null,
        };
      }
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "escalated",
        priority: "P1",
        templateId: "escalated_merchant",
        templateVars: {
          vendorName: verification?.voucher?.vendorName || "the merchant",
        },
        escalateReason: "voucher_double_redeemed",
      };
    }

    case "other":
    case "unclassified":
    default: {
      return {
        resolvedCategory: catConfig.id,
        action: "none",
        status: "needs_clarification",
        priority: "P2",
        templateId: "needs_clarification",
        templateVars: {},
        escalateReason: null,
      };
    }
  }
}
