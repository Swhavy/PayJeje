/**
 * Import function triggers from their respective submodules:
 *
 * const {onCall} = require("firebase-functions/v2/https");
 * const {onDocumentWritten} = require("firebase-functions/v2/firestore");
 *
 * See a full list of supported triggers at https://firebase.google.com/docs/functions
 */

import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import EnvVar from "./var.js";
import { beforeUserSignedIn } from "firebase-functions/v2/identity";
import { Resend } from "resend";
//import { doc, updateDoc, increment } from "firebase/firestore";
import {
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentWritten,
} from "firebase-functions/v2/firestore";
//import logger from "firebase-functions/logger";
import * as logger from "firebase-functions/logger";
import dotenv from "dotenv";
import { defineSecret } from "firebase-functions/params";
import admin from "firebase-admin";
import { getMessaging } from "firebase-admin/messaging";
//import chromium from "chrome-aws-lambda";
//import puppeteer from "puppeteer-core";
import * as functions from "firebase-functions";
import { type } from "node:os";
import crypto from "node:crypto";
import util from "node:util";
//import { user } from "firebase-functions/v1/auth";
//import { log } from "console";
//import CryptoJS from 'crypto-js'
//import { setDoc } from 'firebase/firestore'

import { EXCEL_COMPETITOR_PRICES } from "./excelPricingData.js";
import { createCashbackService } from "./cashbackService.js";
import {
  computeBillPricingAndEarnings,
  mergeBillPricingConfig,
  DEFAULT_BILL_PRICING_CONFIG,
  DEFAULT_DATA_PRICING_CONFIG,
  DATA_CASHBACK_MODEL_VERSION,
  DEFAULT_DATA_PROFIT_CASHBACK_RATE,
  clampDataProfitCashbackRate,
  normalizeDataPricingConfig,
  calculateDataPlanPricing,
} from "./billPricingEngine.js";
import {
  generateTotpSecret,
  buildOtpAuthUri,
  verifyTotpCode,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  consumeRecoveryCode,
} from "./totpService.js";
import {
  dispatchUserNotification,
  dispatchBulkNotifications,
} from "./notificationService.js";
import {
  getPasswordResetEmailHtml,
  getPasswordChangedEmailHtml,
  getEmailVerificationHtml,
  getLoginAlertEmailHtml,
  getPinSecurityEmailHtml,
  getPaywakaLogoAttachment,
  PAYWAKA_LOGO_CID,
} from "./emailTemplates.js";
import {
  validateAndCanonicalizeEmail,
  computeCanonicalEmailHash,
} from "./emailCanonicalizer.js";
import { createPadiDisputeService } from "./disputes/disputeService.js";
import { ENFORCE_APP_CHECK } from "./disputes/config.js";
import { createVerifyAdmin } from "./admin/rbac.js";
import { createAdminService } from "./admin/adminService.js";

if (!admin.apps.length) {
  admin.initializeApp();
}
const db = admin.firestore();

// NOTE: Firebase TOTP MFA is configured via Identity Platform / Authentication Settings.
// Run via an authenticated admin call (or Firebase CLI) rather than module load so cold starts stay clean.
export const enableTotpMfaConfig = onCall(async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Admin privileges required.");
  }
  await admin.auth().projectConfigManager().updateProjectConfig({
    multiFactorConfig: {
      providerConfigs: [
        {
          state: "ENABLED",
          totpProviderConfig: {
            adjacentIntervals: 5,
          },
        },
      ],
    },
  });
  return { status: "enabled", adjacentIntervals: 5 };
});

//dotenv.config();

//const FLW_SECRET_KEY = defineSecret("FLW_SECRET_KEY");
const FLW_SECRET_KEY = new EnvVar("FLW_MSECRET_KEY");
const FLW_WEBHOOK_HASH = new EnvVar("FLW_WEBHOOK_HASH");
const FLW_MERCHANT_ID = new EnvVar("FLW_MERCHANT_ID", { fallback: "100381242" });
//const FLW_WEBHOOK_HASH = defineSecret("FLW_WEBHOOK_HASH");
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
export const PIN_PEPPER_SECRETS = {
  1: defineSecret("PIN_PEPPER_SECRET_V1"),
  // 2: defineSecret("PIN_PEPPER_SECRET_V2"),  // add when you rotate
};
export const PIN_PEPPER_SECRET = PIN_PEPPER_SECRETS[1];
const ALL_PIN_SECRETS = Object.values(PIN_PEPPER_SECRETS);
const REFERRAL_REWARD_POINTS = 20;
const REFERRAL_MIN_BILL_AMOUNT_NAIRA = 1000;
const DAILY_CHECKIN_POINTS = 3;
const STREAK_20_MILESTONE_POINTS = 200;

/**
 * Computes authoritative Nigeria (Africa/Lagos, UTC+1) calendar date parts
 * so client device clock / timezone changes can never affect check-ins or settlements.
 */
export function getLagosDateParts(baseDate = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateKey = formatter.format(baseDate); // YYYY-MM-DD
  const [yStr, mStr, dStr] = dateKey.split("-");
  const noonUtc = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr), 12, 0, 0));
  const yesterdayKey = formatter.format(new Date(noonUtc.getTime() - 86400000));
  return {
    dateKey,
    yesterdayKey,
    year: Number(yStr),
    month: Number(mStr),
    day: Number(dStr),
  };
}

async function syncPsaAccountIndex(accountNumber, accountReference, uid) {
  const cleanNum = String(accountNumber || "").trim();
  const cleanRef = String(accountReference || "").trim();
  if (!cleanNum || !uid) return;
  await db
    .collection("psa_accounts")
    .doc(cleanNum)
    .set(
      {
        uid,
        accountNumber: cleanNum,
        accountReference: cleanRef,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
    .catch((err) => logger.warn(`PSA account index sync warning for ${uid}:`, err?.message));
}

function getTotpEncryptionKey() {
  return (
    process.env.TOTP_ENCRYPTION_KEY ||
    getPinPepper(1) ||
    "paywaka-emulator-totp-dev-key"
  );
}

async function notifyUserSafe(payload) {
  return await dispatchUserNotification({
    db,
    admin,
    getMessaging,
    logger,
    ...payload,
  });
}

export function assertAccountNotFrozen(userData = {}) {
  if (userData?.withdrawalsLocked === true) {
    throw new HttpsError(
      "permission-denied",
      "Outgoing transactions are temporarily locked for your account's security. Please contact PayWaka Support.",
    );
  }
}

export function getFlutterwaveMerchantId() {
  return FLW_MERCHANT_ID.value();
}

/**
 * Monetary & Fee Helpers (Integer Kobo Arithmetic Standard)
 */
export function toKobo(naira) {
  return Math.round(Number(naira || 0) * 100);
}

export function toNairaNumber(kobo) {
  return Number((Number(kobo || 0) / 100).toFixed(2));
}

export function assertWholeNairaKobo(kobo) {
  if (typeof kobo !== "number" || isNaN(kobo) || kobo <= 0) {
    throw new HttpsError("invalid-argument", "Transfer amount must be a positive number.");
  }
  if (kobo % 100 !== 0) {
    throw new HttpsError("invalid-argument", "Transfer amount must be in whole Naira (no fractional kobo).");
  }
}

/**
 * Approved Tiered External Transfer Fee Schedule:
 * - Amount <= ₦5,000 (500,000 kobo) -> ₦10 (1,000 kobo)
 * - Amount ₦5,001 - ₦50,000 (500,100 - 5,000,000 kobo) -> ₦25 (2,500 kobo)
 * - Amount > ₦50,000 (> 5,000,000 kobo) -> ₦50 (5,000 kobo)
 */
export function calculateExternalTransferFeeKobo(amountKobo) {
  if (amountKobo <= 500000) {
    return 1000;
  } else if (amountKobo <= 5000000) {
    return 2500;
  } else {
    return 5000;
  }
}

/**
 * Generates uniform PayWaka references without dashes or underscores:
 * - default: pwk{YYYYMMDD}{10 random digits}
 * - p2p:     pwkp2p{YYYYMMDD}{10 random digits}
 * - fee:     pwkfee{YYYYMMDD}{10 random digits}
 */
export function generatePaywakaRef(type = "default") {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const dateStr = `${yyyy}${mm}${dd}`;
  const rand10 = String(crypto.randomInt(1000000000, 9999999999));

  const kind = String(type || "default").toLowerCase();
  if (kind === "p2p") return `pwkp2p${dateStr}${rand10}`;
  if (kind === "fee") return `pwkfee${dateStr}${rand10}`;
  if (kind === "cashback") return `pwkcb${dateStr}${rand10}`;
  return `pwk${dateStr}${rand10}`;
}

function stripUndefined(obj) {
  const clean = {};
  for (const [key, val] of Object.entries(obj || {})) {
    if (val !== undefined) {
      clean[key] = val;
    }
  }
  return clean;
}

/**
 * Persists a normalized upper-level transaction record in both `Transactions/{txRef}`
 * and `transactions/{txRef}` for fast O(1) conflict resolution, dispute lookup, and auditing.
 */
export async function writeUpperLevelTransaction(txRef, data = {}, firestoreTx = null) {
  if (!txRef) return;
  const participantSet = new Set(
    [
      data.userId,
      data.uid,
      data.senderUid,
      data.recipientUid,
      ...(Array.isArray(data.participantUids) ? data.participantUids : []),
    ].filter(Boolean),
  );

  const upperPayload = stripUndefined({
    ...data,
    tx_ref: data.tx_ref || txRef,
    reference: data.reference || txRef,
    userId: data.userId || data.uid || data.senderUid || data.recipientUid || null,
    uid: data.uid || data.userId || data.senderUid || data.recipientUid || null,
    participantUids: Array.from(participantSet),
    sessionId: data.sessionId || null,
    isP2P: Boolean(data.isP2P),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const capRef = db.collection("Transactions").doc(txRef);
  const lowRef = db.collection("transactions").doc(txRef);

  if (firestoreTx) {
    firestoreTx.set(capRef, upperPayload, { merge: true });
    firestoreTx.set(lowRef, upperPayload, { merge: true });
  } else {
    await Promise.all([
      capRef.set(upperPayload, { merge: true }),
      lowRef.set(upperPayload, { merge: true }),
    ]);
  }
}

export const flutterwaveWebhook = onRequest(async (req, res) => {
  const payload = req.body;
  logger.info("Received webhook payload:", payload);

  const flwHash = FLW_WEBHOOK_HASH.value();
  const receivedHash = req.headers["verif-hash"] || "";
  const bufA = Buffer.from(String(flwHash));
  const bufB = Buffer.from(String(receivedHash));
  if (bufA.length === 0 || bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return res.status(401).send("Unauthorized");
  }

  const transactionData = payload.data || {};
  const rawIncomingRef = transactionData.tx_ref || transactionData.reference || "";
  const incomingRef = String(rawIncomingRef).trim();

  const isInboundTransfer =
    payload.event === "transfer.completed" &&
    transactionData.debit_currency === "PSA" &&
    String(transactionData.narration || "").trim().toUpperCase() === "WALLET FUNDING";

  let userID = null;
  let transferRefMeta = null;

  if (isInboundTransfer || payload.event === "charge.completed") {
    // 1. Inbound Deposit / Charge: Resolve receiving user by server-managed accountReference or psa_accounts index first
    const acctRef = String(
      transactionData.account_reference ||
      transactionData.meta?.account_reference ||
      transactionData.account?.account_reference ||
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
      transactionData.account_number ||
      transactionData.account?.account_number ||
      transactionData.accountNumber ||
      transactionData.virtual_account_number;
    if (!userID && acctNum) {
      const cleanAcctNum = String(acctNum).trim();
      const psaSnap = await db.collection("psa_accounts").doc(cleanAcctNum).get();
      if (psaSnap.exists && psaSnap.data()?.uid) {
        userID = psaSnap.data().uid;
      } else {
        const acctQuery = await db
          .collection("users")
          .where("accountNumber", "==", cleanAcctNum)
          .limit(1)
          .get();
        if (!acctQuery.empty) {
          userID = acctQuery.docs[0].id;
        }
      }
    }
  }

  // 2. Outbound / Reference Lookup (also serves as fallback if account_number lookup misses)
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

    // Legacy Fallback for older dashed references (PWK-UID-TIMESTAMP)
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

  if (payload.event) {
    // BVN Verification
    if (payload.event == "bvn.completed") {
      if (!userID) {
        logger.error(
          `BVN completed webhook received but userID could not be resolved. incomingRef=${incomingRef}`,
        );
        return res.status(200).send("User not found");
      }
      const q = await db
        .collection("users")
        .where("nameOnCard", "==", transactionData["bvn_data"]?.["nameOnCard"])
        .limit(1)
        .get();
      if (!q.empty) return res.status(200).send("success");
      const { data } = payload;
      await db
        .collection("users")
        .doc(userID)
        .collection("KYC")
        .doc("bvnGenerated")
        .set(
          {
            firstName: data?.["first_name"],
            lastName: data?.["last_name"],
            status: data?.["status"],
            email: data?.["bvn_data"]?.["email"],
            gender: data?.["bvn_data"]?.["gender"],
            DOB: data?.["bvn_data"]?.["dateOfBirth"],
            tel1: data?.["bvn_data"]?.["phoneNumber1"],
            tel2: data?.["bvn_data"]?.["phoneNumber2"],
            maritalStatus: data?.["bvn_data"]?.["maritalStatus"],
            stateOfOrigin: data?.["bvn_data"]?.["stateOfOrigin"],
            lgaOfResidence: data?.["bvn_data"]?.["lgaOfResidence"],
            stateOfResidence: data?.["bvn_data"]?.["stateOfResidence"],
            nin: data?.["bvn_data"]?.["nin"],
            nameOnCard: data?.["bvn_data"]?.["nameOnCard"],
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      return res.status(200).send("success");
    }

    // Inbound Payments / Card & Virtual Account Charges
    else if (payload.event == "charge.completed") {
      if (!userID) {
        logger.error(
          `❌ [Webhook Error]: Could not resolve userID for charge.completed with incomingRef=${incomingRef}, account_number=${transactionData?.account_number}`,
          transactionData,
        );
        return res.status(200).send("User not found for charge");
      }

      const rawDepositRef = String(
        transactionData.reference || transactionData.flw_ref || transactionData.tx_ref || transactionData.id || "",
      ).trim();
      const sessionId =
        rawDepositRef.replace(/^PSA_/i, "").trim() ||
        String(transactionData.id || Date.now());

      const incomingStatus = String(transactionData.status || "").toUpperCase();
      const isSuccessful = incomingStatus === "SUCCESSFUL";
      const creditAmount = Number(
        transactionData.amount ||
        transactionData.charged_amount ||
        transactionData.settlement_amount ||
        0,
      );

      if (
        isSuccessful &&
        creditAmount > 0 &&
        transactionData.id &&
        process.env.FUNCTIONS_EMULATOR !== "true"
      ) {
        try {
          const verifyRes = await fetch(
            `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionData.id)}/verify`,
            {
              method: "GET",
              headers: {
                Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
                Accept: "application/json",
              },
            },
          );
          const verifyJson = await verifyRes.json().catch(() => null);
          const verifiedStatus = String(verifyJson?.data?.status || "").toUpperCase();
          const verifiedCurrency = String(verifyJson?.data?.currency || "").toUpperCase();
          const verifiedAmount = Number(verifyJson?.data?.amount || 0);
          if (
            !verifyRes.ok ||
            verifyJson?.status !== "success" ||
            verifiedStatus !== "SUCCESSFUL" ||
            verifiedCurrency !== "NGN" ||
            verifiedAmount < creditAmount
          ) {
            logger.error(
              `❌ [Webhook Verify Rejected]: flwId=${transactionData.id}, verifiedStatus=${verifiedStatus}, verifiedCurrency=${verifiedCurrency}, verifiedAmount=${verifiedAmount}, expected=${creditAmount}`,
            );
            return res.status(200).send("Transaction verification failed");
          }
        } catch (verifyErr) {
          logger.error(
            `❌ [Webhook Verify Error]: Could not verify flwId=${transactionData.id}:`,
            verifyErr?.message || verifyErr,
          );
          return res.status(500).send("Temporary verification failure");
        }
      }

      const senderName =
        String(
          transactionData.meta?.sender_name ||
          transactionData.customer?.name ||
          transactionData.fullname ||
          "External Sender",
        )
          .replace(/^PAYOUTSUB\s+/i, "")
          .trim() || "External Sender";
      const senderAccountNumber = transactionData.meta?.sender_account_number || "";
      const senderBankCode = transactionData.meta?.sender_bank_code || "";
      const recipientAccountNumber =
        transactionData.account_number ||
        transactionData.account?.account_number ||
        "";
      const recipientBankName = transactionData.bank_name || "Wema Bank PLC";

      try {
        await db.runTransaction(async (t) => {
          const userRef = db.collection("users").doc(userID);
          const sessionLockRef = db.collection("deposit_sessions").doc(sessionId);
          const [userDoc, sessionSnap] = await Promise.all([
            t.get(userRef),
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

          const alreadyDone =
            (sessionSnap.exists &&
              ["SUCCESSFUL", "successful"].includes(sessionSnap.data()?.status)) ||
            (existingTx.exists &&
              ["SUCCESSFUL", "successful", "completed"].includes(
                String(existingTx.data()?.status || ""),
              ));

          if (alreadyDone) {
            logger.info(
              `⚡ [Idempotent Deposit Webhook]: sessionId=${sessionId} (tx_ref=${paywakaRef}) already processed for user ${userID}`,
            );
            return;
          }

          const uData = userDoc.data() || {};
          const recipientName =
            `${uData.firstName || ""} ${uData.lastName || ""}`.trim() ||
            uData.userName ||
            "PayWaka User";

          if (isSuccessful && creditAmount > 0) {
            t.update(userRef, {
              walletBalance: admin.firestore.FieldValue.increment(creditAmount),
              walletBalanceKobo: admin.firestore.FieldValue.increment(toKobo(creditAmount)),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            logger.info(
              `💰 [Wallet Credited]: Added ₦${creditAmount} to user ${userID}'s wallet via charge.completed! (ref=${paywakaRef}, sessionId=${sessionId})`,
            );
          }

          const isoNow =
            transactionData.created_at || transactionData.createdAt || new Date().toISOString();
          const createdTimestamp =
            transactionData.created_at || transactionData.createdAt
              ? admin.firestore.Timestamp.fromDate(
                new Date(transactionData.created_at || transactionData.createdAt),
              )
              : admin.firestore.FieldValue.serverTimestamp();

          const depositTxPayload = stripUndefined({
            ...transactionData,
            tx_ref: paywakaRef,
            reference: paywakaRef,
            sessionId,
            flw_ref: rawDepositRef,
            flwTransferId: transactionData.id || null,
            userId: userID,
            uid: userID,
            recipientUid: userID,
            recipientName,
            amount: creditAmount,
            amountKobo: toKobo(creditAmount),
            fee: Number(transactionData.fee || 0),
            currency: transactionData.currency || "NGN",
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
            narration: transactionData.narration || `Transfer from ${senderName}`,
            status: isSuccessful ? "SUCCESSFUL" : incomingStatus || "FAILED",
            created_at: isoNow,
            createdAt: createdTimestamp,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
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
              status: isSuccessful ? "SUCCESSFUL" : incomingStatus || "FAILED",
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            },
            { merge: true },
          );

          t.set(txDocRef, depositTxPayload, { merge: true });
          await writeUpperLevelTransaction(paywakaRef, depositTxPayload, t);
        });

        logger.info(
          `✅ [charge.completed processed]: sessionId=${sessionId} for user ${userID}`,
        );
        if (isSuccessful && creditAmount > 0) {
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
        return res.status(200).send("success");
      } catch (err) {
        logger.error("❌ [charge.completed failed to process]:", err);
        return res.status(200).send("success");
      }
    }

    // Transfers (Inbound PSA Funding, Outbound Withdrawals & P2P Guard)
    else if (payload.event == "transfer.completed") {
      if (!userID) {
        logger.error(
          `❌ [Webhook Error]: Could not resolve userID for transfer.completed with incomingRef=${incomingRef}, account_number=${transactionData?.account_number}`,
          transactionData,
        );
        return res.status(200).send("User not found for transfer");
      }

      // Guard 1: Protect P2P, Cashback-to-Wallet, and Sweep ledger records from being overwritten by Flutterwave's generic PSA webhook
      const isP2PWebhook =
        incomingRef.toLowerCase().startsWith("pwkp2p") ||
        incomingRef.startsWith("PWK-P2P-") ||
        transferRefMeta?.type === "P2P";

      const isInternalCashbackOrSweepWebhook =
        incomingRef.toLowerCase().startsWith("pwkcb") ||
        incomingRef.toLowerCase().startsWith("pwksweep") ||
        transferRefMeta?.type === "CASHBACK_TO_WALLET" ||
        transferRefMeta?.type === "MERCHANT_SWEEP";

      if (isInternalCashbackOrSweepWebhook) {
        logger.info(
          `🛡️ [Internal Transfer Webhook Guard]: Preserving ledger for ${incomingRef} (${transferRefMeta?.type || "INTERNAL"}).`,
        );
        return res.status(200).send("success");
      }

      if (isP2PWebhook) {
        logger.info(
          `🛡️ [P2P Webhook Guard]: Preserving clean PayWaka P2P sender/recipient records for ${incomingRef}.`,
        );
        const gatewayStatus = String(transactionData.status || "").toUpperCase();
        await Promise.all([
          db
            .collection("transfer_references")
            .doc(incomingRef)
            .set(
              {
                flwWebhookId: transactionData.id || null,
                flwWebhookStatus: gatewayStatus || null,
                webhookReceivedAt: admin.firestore.FieldValue.serverTimestamp(),
              },
              { merge: true },
            ),
          writeUpperLevelTransaction(incomingRef, {
            flwTransferId: transactionData.id || null,
            flwWebhookStatus: gatewayStatus || null,
            webhookReceivedAt: admin.firestore.FieldValue.serverTimestamp(),
          }),
        ]).catch((e) => logger.warn("P2P webhook metadata update skipped:", e.message));

        return res.status(200).send("success");
      }

      const isCredit = isInboundTransfer;
      const incomingStatus = String(transactionData.status || "").toUpperCase();
      const numAmount = Number(transactionData.amount || 0);
      const isTerminalSuccess = incomingStatus === "SUCCESSFUL";
      const isTerminalFailure =
        incomingStatus === "FAILED" || incomingStatus === "CANCELLED";

      if (isCredit) {
        // =================================================================
        // INBOUND WALLET DEPOSIT: Strip "PSA_" into sessionId + Session Lock
        // =================================================================
        const rawDepositRef = String(
          transactionData.reference ||
          transactionData.flw_ref ||
          transactionData.id ||
          `${transactionData.account_number || "psa"}-${transactionData.created_at || ""}`,
        ).trim();
        const sessionId = rawDepositRef.replace(/^PSA_/i, "").trim();

        const senderName =
          String(
            transactionData.meta?.sender_name ||
            transactionData.fullname ||
            "External Sender",
          )
            .replace(/^PAYOUTSUB\s+/i, "")
            .trim() || "External Sender";
        const senderAccountNumber = transactionData.meta?.sender_account_number || "";
        const senderBankCode = transactionData.meta?.sender_bank_code || "";
        const recipientAccountNumber = transactionData.account_number || "";
        const recipientBankName = transactionData.bank_name || "Wema Bank PLC";

        try {
          await db.runTransaction(async (t) => {
            const userRef = db.collection("users").doc(userID);
            const sessionLockRef = db.collection("deposit_sessions").doc(sessionId);
            const [userSnap, sessionSnap] = await Promise.all([
              t.get(userRef),
              t.get(sessionLockRef),
            ]);

            if (!userSnap.exists) {
              throw new Error(`User ${userID} not found`);
            }

            const paywakaRef =
              sessionSnap.exists && sessionSnap.data()?.tx_ref
                ? sessionSnap.data().tx_ref
                : generatePaywakaRef("default");

            const txDocRef = userRef.collection("Transactions").doc(paywakaRef);
            const existingDoc = await t.get(txDocRef);

            const wasAlreadyTerminal =
              (sessionSnap.exists &&
                ["SUCCESSFUL", "FAILED", "CANCELLED"].includes(
                  String(sessionSnap.data()?.status || "").toUpperCase(),
                )) ||
              (existingDoc.exists &&
                ["SUCCESSFUL", "FAILED", "CANCELLED"].includes(
                  String(existingDoc.data()?.status || "").toUpperCase(),
                ));

            if (wasAlreadyTerminal) {
              logger.info(
                `⚡ [Idempotent PSA Deposit]: Duplicate webhook ignored for sessionId=${sessionId} (tx_ref=${paywakaRef})`,
              );
              return;
            }

            if (isTerminalSuccess && numAmount > 0) {
              t.update(userRef, {
                walletBalance: admin.firestore.FieldValue.increment(numAmount),
                walletBalanceKobo: admin.firestore.FieldValue.increment(toKobo(numAmount)),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
              logger.info(
                `💰 [PSA Inbound Transfer]: Credited ₦${numAmount} to user ${userID} (ref=${paywakaRef}, sessionId=${sessionId})`,
              );
            }

            const uData = userSnap.data() || {};
            const recipientName =
              `${uData.firstName || ""} ${uData.lastName || ""}`.trim() ||
              uData.userName ||
              "PayWaka User";

            const depositTxData = stripUndefined({
              ...transactionData,
              tx_ref: paywakaRef,
              reference: paywakaRef,
              sessionId,
              flw_ref: rawDepositRef,
              flwTransferId: transactionData.id || null,
              userId: userID,
              uid: userID,
              recipientUid: userID,
              recipientName,
              amount: numAmount,
              amountKobo: toKobo(numAmount),
              fee: Number(transactionData.fee || 0),
              feeKobo: toKobo(Number(transactionData.fee || 0)),
              currency: transactionData.currency || "NGN",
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
              narration: transactionData.narration || "WALLET FUNDING",
              status: incomingStatus || "SUCCESSFUL",
              created_at:
                transactionData.created_at ||
                transactionData.createdAt ||
                new Date().toISOString(),
              createdAt:
                existingDoc.exists && existingDoc.data()?.createdAt
                  ? existingDoc.data().createdAt
                  : transactionData.created_at || transactionData.createdAt
                    ? admin.firestore.Timestamp.fromDate(
                      new Date(transactionData.created_at || transactionData.createdAt),
                    )
                    : admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            t.set(
              sessionLockRef,
              {
                sessionId,
                rawFlwRef: rawDepositRef,
                tx_ref: paywakaRef,
                uid: userID,
                amount: numAmount,
                senderName,
                status: incomingStatus || "SUCCESSFUL",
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
                amount: numAmount,
                status: incomingStatus || "SUCCESSFUL",
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              },
              { merge: true },
            );

            t.set(txDocRef, depositTxData, { merge: true });
            await writeUpperLevelTransaction(paywakaRef, depositTxData, t);
          });

          logger.info(
            `✅ PSA deposit sessionId=${sessionId} processed cleanly for user ${userID}`,
          );
          if (isTerminalSuccess && numAmount > 0) {
            await notifyUserSafe({
              uid: userID,
              title: "Wallet Credited",
              message: `₦${numAmount.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} from ${senderName} was deposited into your wallet.`,
              type: "success",
              category: "wallet",
              details: `Ref: ${paywakaRef}`,
              link: "/wallet",
            });
          }
          return res.status(200).send("success");
        } catch (err) {
          logger.error("Failed to process inbound deposit transfer.completed:", err);
          return res.status(200).send("success");
        }
      } else {
        // =================================================================
        // OUTBOUND WITHDRAWAL COMPLETION / FAILURE RECONCILIATION
        // =================================================================
        const resolvedTxRef = incomingRef || String(transactionData.id || "");
        const txDocRef = db
          .collection("users")
          .doc(userID)
          .collection("Transactions")
          .doc(resolvedTxRef);

        try {
          await db.runTransaction(async (t) => {
            const userRef = db.collection("users").doc(userID);
            const [userSnap, existingDoc] = await Promise.all([
              t.get(userRef),
              t.get(txDocRef),
            ]);

            if (!userSnap.exists) {
              throw new Error(`User ${userID} not found`);
            }

            const existingData = existingDoc.exists ? existingDoc.data() || {} : {};
            const currentStatusUpper = String(existingData.status || "").toUpperCase();

            if (
              existingDoc.exists &&
              (currentStatusUpper === incomingStatus ||
                (existingData.failureReason === "Request timed out" &&
                  incomingStatus === "PENDING"))
            ) {
              logger.info(
                `Duplicate withdrawal webhook ignored, status unchanged: ${resolvedTxRef} (${incomingStatus})`,
              );
              return;
            }

            const wasAlreadyTerminal = [
              "SUCCESSFUL",
              "FAILED",
              "CANCELLED",
            ].includes(currentStatusUpper);

            const resolvedFee =
              existingData.fee !== undefined
                ? Number(existingData.fee)
                : Number(
                  calculateExternalTransferFeeKobo(toKobo(numAmount)) / 100,
                );

            if (!wasAlreadyTerminal && isTerminalFailure && numAmount > 0) {
              const totalRefundNaira = numAmount + resolvedFee;
              const totalRefundKobo = toKobo(totalRefundNaira);

              t.update(userRef, {
                walletBalance: admin.firestore.FieldValue.increment(totalRefundNaira),
                walletBalanceKobo: admin.firestore.FieldValue.increment(totalRefundKobo),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
              logger.info(
                `🔄 [Withdrawal Refund]: Refunded ₦${totalRefundNaira} (Principal ₦${numAmount} + Fee ₦${resolvedFee}) to user ${userID}'s wallet!`,
              );

              if (existingData.feeRef) {
                t.set(
                  userRef.collection("Transactions").doc(existingData.feeRef),
                  {
                    status: "FAILED",
                    failureReason: "Parent transfer failed; fee refunded",
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                  },
                  { merge: true },
                );
                await writeUpperLevelTransaction(
                  existingData.feeRef,
                  {
                    uid: userID,
                    userId: userID,
                    status: "FAILED",
                    failureReason: "Parent transfer failed; fee refunded",
                  },
                  t,
                );
              }
            }

            if (isTerminalSuccess && existingData.feeRef) {
              t.set(
                userRef.collection("Transactions").doc(existingData.feeRef),
                {
                  status: "SUCCESSFUL",
                  updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                },
                { merge: true },
              );
              await writeUpperLevelTransaction(
                existingData.feeRef,
                {
                  uid: userID,
                  userId: userID,
                  status: "SUCCESSFUL",
                },
                t,
              );
            }

            const cleanFullname = String(transactionData.fullname || "")
              .replace(/^PAYOUTSUB\s+/i, "")
              .trim();
            const recipientName =
              existingData.recipientName ||
              existingData.accountHolder ||
              cleanFullname ||
              transactionData.bank_name ||
              "Beneficiary";
            const recipientBankName =
              existingData.recipientBankName ||
              existingData.bankName ||
              transactionData.bank_name ||
              "Bank";
            const recipientAccountNumber =
              existingData.recipientAccountNumber ||
              existingData.account_number ||
              transactionData.account_number ||
              "";

            const withdrawalUpdateData = stripUndefined({
              ...transactionData,
              tx_ref: resolvedTxRef,
              reference: resolvedTxRef,
              flw_ref: transactionData.reference || transactionData.flw_ref || resolvedTxRef,
              flwTransferId: transactionData.id || null,
              userId: userID,
              uid: userID,
              senderUid: existingData.senderUid || userID,
              senderName: existingData.senderName || "PayWaka User",
              amount: existingData.amount ?? numAmount,
              fee: resolvedFee,
              currency: transactionData.currency || "NGN",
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
                transactionData.narration ||
                `Transfer to ${recipientName} | ${resolvedTxRef}`,
              status: incomingStatus,
              failureReason: isTerminalFailure
                ? (transactionData.complete_message || transactionData.provider_response || "Transfer declined")
                : existingData.failureReason ?? null,
              createdAt:
                existingDoc.exists && existingData.createdAt
                  ? existingData.createdAt
                  : transactionData.created_at || transactionData.createdAt
                    ? admin.firestore.Timestamp.fromDate(
                      new Date(transactionData.created_at || transactionData.createdAt),
                    )
                    : admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            t.set(txDocRef, withdrawalUpdateData, { merge: true });
            t.set(
              db.collection("transfer_references").doc(resolvedTxRef),
              {
                status: incomingStatus,
                flwData: transactionData,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            await writeUpperLevelTransaction(resolvedTxRef, withdrawalUpdateData, t);
          });

          logger.info(
            `✅ Withdrawal ${resolvedTxRef} updated to status ${incomingStatus} for user ${userID}`,
          );
          if (isTerminalSuccess) {
            await notifyUserSafe({
              uid: userID,
              title: "Transfer Successful",
              message: `Your ₦${numAmount.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} bank transfer is complete.`,
              type: "success",
              category: "transfer",
              details: `Ref: ${resolvedTxRef}`,
              link: `/Receipts/${resolvedTxRef}/${userID}`,
            });
          } else if (isTerminalFailure) {
            await notifyUserSafe({
              uid: userID,
              title: "Transfer Failed & Refunded",
              message: `Your ₦${numAmount.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} transfer could not be completed and has been refunded to your wallet.`,
              type: "alert",
              category: "transfer",
              details: `Ref: ${resolvedTxRef}`,
              link: "/wallet",
            });
          }
          return res.status(200).send("success");
        } catch (err) {
          logger.error("Failed to process outbound withdrawal transfer.completed:", err);
          return res.status(200).send("success");
        }
      }
    }

    // Bills payment
    else if (payload.event == "singlebillpayment.status") {
      const billRef = incomingRef;
      const billData = stripUndefined({
        narration: "bill",
        ...transactionData,
        tx_ref: billRef,
        reference: billRef,
        userId: userID,
        uid: userID,
        createdAt: transactionData.createdAt
          ? admin.firestore.Timestamp.fromDate(new Date(transactionData.createdAt))
          : admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      await db
        .collection("users")
        .doc(userID)
        .collection("Transactions")
        .doc(billRef)
        .set(billData, { merge: true });
      await writeUpperLevelTransaction(billRef, billData);
      logger.info("bills payment completed:", transactionData);
    }
  }

  return res.status(200).send("success");
});

// const encryption = (BVN, key) => {
//   const encryptedKey = CrptoJS.enc.utf8.parse(key)

//   const mainEncryption = CryptoJS.AES.encrypt(
//     JSON.stringify(BVN),
//     encryptedKey,
//     {
//       mode: CryptoJS.mode.ECB,
//       padding: CryptoJS.pad.Pkcs7,
//     }
//   )

//   return mainEncryption.toString()
// }

export const initiateBVNConsent = onCall(async (req, context) => {
  const { firstname, lastname, bvn, redirectURL } = req.data;

  //API timeout Controller
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout

  //encryption(BVN, process.env.FLW_ENCRYPTION_KEY)

  try {
    const res = await fetch(
      "https://api.flutterwave.com/v3/bvn/verifications",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          firstname,
          lastname,
          bvn,
          redirectURL,
        }),
        signal: controller.signal, // Attached the abort signal
      },
    );
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    console.log("yeah this is from BVNCOnsent context: ", context.auth);
    logger.info("yeah this is from BVNCOnsent context: ", context.auth);
    return res.json();
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error initiating BVN consent:", error);
    return { status: "error", message: "Failed to initiate BVN consent" };
  }
});

//wallet functions
export const createWallet = async (
  email,
  phonenumber,
  firstName,
  lastName,
  country,
  uid,
) => {
  if (!email || !phonenumber || !firstName || !lastName || !country || !uid)
    return logger.error("Missing required parameters for createWallet");

  if (process.env.FUNCTIONS_EMULATOR === "true" && (email.includes("@paywaka.demo") || email.includes("@paywaka.test"))) {
    return { status: "success", accountReference: `mock_ref_${uid}`, isMock: true };
  }

  const payload = {
    account_name: `${firstName} ${lastName}`.trim(),
    email: email.trim().toLowerCase(),
    country: country || "NG",
    mobilenumber: phonenumber,
  };
  console.log("hey wallet dets", payload);
  // Retry configuration
  const MAX_RETRIES = 3;
  const BASE_DELAY = 1000; // 1 second
  const MAX_DELAY = 10000; // 10 seconds

  // Helper function to determine if error is retryable
  const isRetryableError = (error, response) => {
    // Network errors and timeouts are retryable
    if (error?.name === "AbortError" || error?.code === "ECONNRESET")
      return true;

    // 5xx server errors are retryable
    if (response && response.status >= 500) return true;

    // 429 rate limiting is retryable
    if (response && response.status === 429) return true;

    // Connection errors
    if (
      response?.message?.includes("Validation error") ||
      error?.message?.includes("fetch failed") ||
      error?.message?.includes("network") ||
      error?.message?.includes("ENOTFOUND")
    )
      return true;

    return false;
  };

  // Exponential backoff with jitter
  const calculateDelay = (attempt) => {
    const exponentialDelay = BASE_DELAY * Math.pow(2, attempt);
    const jitter = Math.random() * 1000; // Add randomness to prevent thundering herd
    return Math.min(exponentialDelay + jitter, MAX_DELAY);
  };

  // Main retry logic
  const makeRequestWithRetry = async (attempt = 0) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
    }, 20000); // 20 seconds timeout

    try {
      logger.info(
        `Creating wallet attempt ${attempt + 1}/${MAX_RETRIES + 1
        } for user ${uid}`,
      );

      const res = await fetch(
        "https://api.flutterwave.com/v3/payout-subaccounts",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
            "Content-Type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        },
      );

      clearTimeout(timeout);

      // Check for HTTP errors
      if (!res.ok) {
        const errorText = await res.text();

        let errorJson;
        try {
          errorJson = JSON.parse(errorText);
          logger.error("Flutterwave validation error:", errorJson);
        } catch {
          logger.error("Flutterwave returned non-JSON:", errorText);
        }

        logger.warn(
          `HTTP ${res.status} error on attempt ${attempt + 1}: ` + errorText,
        );

        // If it's a retryable error and we have retries left
        if (isRetryableError(null, res) && attempt < MAX_RETRIES) {
          const delay = calculateDelay(attempt);
          logger.info(`Retrying in ${delay}ms...`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          return makeRequestWithRetry(attempt + 1);
        }
        if (errorJson?.message === "Email already exists") {
          logger.info(
            "Email already exists, fetching existing wallet to store to the DB",
          );
          const fetchWallets = await getWallets(email);

          if (fetchWallets?.status === "success") {
            logger.info("successfully fetched existing wallets");
            await db.collection("users").doc(uid).update({
              accountReference: fetchWallets?.accountReference,
              barter_id: fetchWallets?.barter_id,
              accountNumber: fetchWallets?.accountNumber,
            });
            await syncPsaAccountIndex(
              fetchWallets?.accountNumber,
              fetchWallets?.accountReference,
              uid,
            );
            return {
              status: "success",
              message: "Wallet created successfull",
              accountReference: fetchWallets?.accountReference,
            };
          } else {
            throw new Error(
              `error occured while fetching existing wallets: ${fetchWallets?.message}`,
            );
          }
        }

        // If not retryable or no retries left, throw error
        throw new Error(`HTTP ${res.status}: ${errorText}`);
      }

      const wallet = await res.json();

      if (wallet.status === "success") {
        logger.info(
          `Wallet created successfully for user ${uid} on attempt ${attempt + 1
          }`,
        );

        // Update database
        await db.collection("users").doc(uid).update({
          accountReference: wallet?.data?.account_reference,
          barter_id: wallet?.data?.barter_id,
          flw_psa_id: wallet?.data?.id || "",
          psa_nuban: wallet?.data?.nuban || "",
          psaStatus: "ACTIVE",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        await db.collection("failedWallets").doc(uid).delete().catch(() => { });

        return {
          status: "success",
          message: "Wallet created successfully",
          accountReference: wallet?.data?.account_reference,
          attempt: attempt + 1, // Include attempt info for monitoring
        };
      } else {
        const errorMsg = wallet.message || "Unknown error from Flutterwave";
        logger.warn(
          `Wallet creation failed on attempt ${attempt + 1}: ` + errorMsg,
        );

        // Check if this is a retryable API error (you may want to customize this based on Flutterwave's error codes)
        if (
          attempt < MAX_RETRIES &&
          (errorMsg.includes("timeout") ||
            errorMsg.includes("temporarily unavailable") ||
            errorMsg.includes("Validation error") ||
            errorMsg.includes("try again"))
        ) {
          const delay = calculateDelay(attempt);
          logger.info(`Retrying in ${delay}ms due to API error: ` + errorMsg);
          await new Promise((resolve) => setTimeout(resolve, delay));
          return makeRequestWithRetry(attempt + 1);
        }

        // Non-retryable API error or max retries reached
        throw new Error(`API Error: ${errorMsg}`);
      }
    } catch (error) {
      clearTimeout(timeout);
      if (error?.message === "Email already exists" && attempt < MAX_RETRIES) {
        logger.info(
          "Email already exists, fetching existing wallet to store to the DB",
        );
        const fetchWallets = await getWallets(email);

        if (fetchWallets?.status === "success") {
          logger.info("successfully fetched existing wallets");
          await db.collection("users").doc(uid).update({
            accountReference: fetchWallets?.accountReference,
            barter_id: fetchWallets?.barter_id,
            accountNumber: fetchWallets?.nuban,
          });
          await syncPsaAccountIndex(
            fetchWallets?.nuban,
            fetchWallets?.accountReference,
            uid,
          );
          return {
            status: "success",
            message: "Wallet created successfully",
            accountReference: fetchWallets?.accountReference,
          };
        } else {
          throw new Error(
            `error occured while fetching existing wallets: ${fetchWallets?.message}`,
          );
        }
      } else if (error.name === "AbortError") {
        logger.warn(
          `Request timeout on attempt ${attempt + 1} for user ${uid}`,
        );

        if (attempt < MAX_RETRIES) {
          const fetchWallets = await getWallets(email);
          logger.info(
            "fetching wallets to search for user before hitting retry logic ",
            fetchWallets,
          );
          if (fetchWallets?.status === "success") {
            logger.info("successfully fetched wallets");
            await db.collection("users").doc(uid).update({
              accountReference: fetchWallets?.accountReference,
              barter_id: fetchWallets?.barter_id,
              accountNumber: fetchWallets?.accountNumber,
            });
            await syncPsaAccountIndex(
              fetchWallets?.accountNumber,
              fetchWallets?.accountReference,
              uid,
            );
            return {
              status: "success",
              message: "Wallet created successfull",
              accountReference: fetchWallets?.accountReference,
            };
          } else {
            logger.info("error fetching wallets");
            const delay = calculateDelay(attempt);
            logger.info(`Retrying in ${delay}ms after timeout: ` + error);
            await new Promise((resolve) => setTimeout(resolve, delay));
            return makeRequestWithRetry(attempt + 1);
          }
        }
      } else if (isRetryableError(error) && attempt < MAX_RETRIES) {
        logger.warn(
          `Retryable error on attempt ${attempt + 1}:`,
          error.message,
        );
        const delay = calculateDelay(attempt);
        logger.info(`Retrying in ${delay}ms: ` + error);
        await new Promise((resolve) => setTimeout(resolve, delay));
        return makeRequestWithRetry(attempt + 1);
      }

      // Either not retryable or max retries reached
      logger.error(`Final error after ${attempt + 1} attempts:`, error);
      await db
        .collection("failedWallets")
        .doc(uid)
        .set(
          {
            ...payload,
            walletStatus: "idle",
            retryWalletCreation: true,
            walletError: error.message,
          },
          { merge: true },
        );
      throw error;
    }
  };

  // Execute the request with retry logic
  try {
    return await makeRequestWithRetry();
  } catch (error) {
    if (error.name === "AbortError") {
      return {
        status: "error",
        message: "Request timed out after multiple attempts",
        attempts: MAX_RETRIES + 1,
      };
    }

    return {
      status: "error",
      message: "Failed to create wallet after multiple attempts: " + error,
      error: error.message,
      attempts: MAX_RETRIES + 1,
    };
  }
};

//create virtual account

const createVirtualAccount = async (accountReference, uid) => {
  if (!accountReference)
    return logger.error("Missing required parameters for virtual account");

  // Fast path: Check if user in Firestore already has an accountNumber and accountReference
  try {
    const userSnap = await db.collection("users").doc(uid).get();
    if (userSnap.exists) {
      const uData = userSnap.data();
      if (uData.accountNumber && uData.accountReference) {
        logger.info(`✅ User ${uid} already has active virtual account ${uData.accountNumber}`);
        await db.collection("failedWallets").doc(uid).delete().catch(() => { });
        return {
          status: "success",
          message: "Virtual account already active",
          accountReference: uData.accountReference,
          accountNumber: uData.accountNumber,
          bankName: uData.bankName || "Wema Bank PLC",
          bankCode: uData.bankCode || "035",
        };
      }
    }
  } catch (chkErr) {
    logger.warn("Pre-check error in createVirtualAccount:", chkErr);
  }

  // Retry configuration
  const MAX_RETRIES = 3;
  const BASE_DELAY = 1000; // 1 second
  const MAX_DELAY = 10000; // 10 seconds

  // Helper function to determine if error is retryable
  const isRetryableError = (error, response) => {
    // Network errors and timeouts are retryable
    if (error?.name === "AbortError" || error?.code === "ECONNRESET")
      return true;

    // 5xx server errors are retryable
    if (response && response.status >= 500) return true;

    // 429 rate limiting is retryable
    if (response && response.status === 429) return true;

    // Connection errors
    if (
      response?.message?.includes("Validation error") ||
      error?.message?.includes("fetch failed") ||
      error?.message?.includes("network") ||
      error?.message?.includes("ENOTFOUND")
    )
      return true;

    return false;
  };

  // Exponential backoff with jitter
  const calculateDelay = (attempt) => {
    const exponentialDelay = BASE_DELAY * Math.pow(2, attempt);
    const jitter = Math.random() * 1000; // Add randomness to prevent thundering herd
    return Math.min(exponentialDelay + jitter, MAX_DELAY);
  };

  // Main retry logic
  const makeRequestWithRetry = async (attempt = 0) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
    }, 10000); // 10 seconds timeout

    try {
      logger.info(
        `Creating Virtual wallet attempt ${attempt + 1}/${MAX_RETRIES + 1
        } for user ${uid}`,
      );

      const res = await fetch(
        `https://api.flutterwave.com/v3/payout-subaccounts/${accountReference}/static-account?currency=NGN`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
          },
          signal: controller.signal,
        },
      );

      clearTimeout(timeout);

      // Check for HTTP errors
      if (!res.ok) {
        const errorText = await res.text();
        logger.warn(
          `HTTP ${res.status} error on attempt ${attempt + 1}:`,
          errorText,
        );

        // Fallback for PSA created with bank_code 035:
        // Flutterwave will reject GET static-account if PSA was already assigned bank_code 035,
        // because the PSA itself ALREADY possesses its own dedicated NUBAN!
        if (errorText.includes("PSA bank code 035 is not available") || errorText.includes("bank code 035") || errorText.includes("035")) {
          logger.info(`ℹ️ PSA ${accountReference} is bound to bank_code 035. Fetching dedicated PSA details...`);
          try {
            const psaRes = await fetch(
              `https://api.flutterwave.com/v3/payout-subaccounts/${accountReference}`,
              {
                headers: {
                  Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
                  Accept: "application/json",
                },
              }
            );
            const psaJson = await psaRes.json();
            if (psaJson.status === "success" && psaJson.data?.nuban) {
              const psaData = psaJson.data;
              logger.info(`🎉 Successfully retrieved dedicated PSA NUBAN ${psaData.nuban} for user ${uid}!`);
              await db.collection("users").doc(uid).update({
                accountNumber: psaData.nuban,
                bankName: psaData.bank_name || "Wema Bank PLC",
                bankCode: psaData.bank_code || "035",
                accountReference: psaData.account_reference,
                barter_id: psaData.barter_id,
                flw_psa_id: psaData.id || "",
                psaStatus: psaData.status || "ACTIVE",
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
              await syncPsaAccountIndex(psaData.nuban, psaData.account_reference, uid);
              await db.collection("failedWallets").doc(uid).delete().catch(() => { });
              return {
                status: "success",
                message: "Virtual account resolved from dedicated PSA NUBAN",
                accountReference: psaData.account_reference,
                accountNumber: psaData.nuban,
                bankName: psaData.bank_name || "Wema Bank PLC",
                bankCode: psaData.bank_code || "035",
              };
            }
          } catch (fetchErr) {
            logger.error("Failed to query PSA details on 035 fallback:", fetchErr);
          }
        }

        // If it's a retryable error and we have retries left
        if (isRetryableError(null, res) && attempt < MAX_RETRIES) {
          const delay = calculateDelay(attempt);
          logger.info(`Retrying in ${delay}ms...`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          return makeRequestWithRetry(attempt + 1);
        }

        // If not retryable or no retries left, throw error
        throw new Error(`HTTP ${res.status}: ${errorText}`);
      }

      const wallet = await res.json();

      if (wallet.status === "success") {
        logger.info(
          `Virtual Wallet created successfully for user ${uid} on attempt ${attempt + 1
          }`,
          wallet,
        );

        // Update database
        const resolvedAccountNumber = wallet?.data?.static_account || wallet?.data?.nuban;
        const resolvedAccountRef = wallet?.data?.account_reference || accountReference;
        await db.collection("users").doc(uid).update({
          accountNumber: resolvedAccountNumber,
          bankName: wallet?.data?.bank_name || "Wema Bank PLC",
          bankCode: wallet?.data?.bank_code || "035",
          accountReference: resolvedAccountRef,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        await syncPsaAccountIndex(resolvedAccountNumber, resolvedAccountRef, uid);
        await db.collection("failedWallets").doc(uid).delete().catch(() => { });

        return {
          status: "success",
          message: "Virtual created successfully",
          accountReference: wallet?.data?.account_reference,
          accountNumber: wallet?.data?.static_account || wallet?.data?.nuban,
          attempt: attempt + 1, // Include attempt info for monitoring
        };
      } else {
        const errorMsg = wallet.message || "Unknown error from Flutterwave";
        logger.warn(
          `Virtual Wallet creation failed on attempt ${attempt + 1}:`,
          errorMsg,
        );

        if (errorMsg.includes("PSA bank code 035 is not available") || errorMsg.includes("bank code 035") || errorMsg.includes("035")) {
          logger.info(`ℹ️ PSA ${accountReference} is bound to bank_code 035. Fetching dedicated PSA details...`);
          try {
            const psaRes = await fetch(
              `https://api.flutterwave.com/v3/payout-subaccounts/${accountReference}`,
              {
                headers: {
                  Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
                  Accept: "application/json",
                },
              }
            );
            const psaJson = await psaRes.json();
            if (psaJson.status === "success" && psaJson.data?.nuban) {
              const psaData = psaJson.data;
              logger.info(`🎉 Successfully retrieved dedicated PSA NUBAN ${psaData.nuban} for user ${uid}!`);
              await db.collection("users").doc(uid).update({
                accountNumber: psaData.nuban,
                bankName: psaData.bank_name || "Wema Bank PLC",
                bankCode: psaData.bank_code || "035",
                accountReference: psaData.account_reference,
                barter_id: psaData.barter_id,
                flw_psa_id: psaData.id || "",
                psaStatus: psaData.status || "ACTIVE",
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
              await syncPsaAccountIndex(psaData.nuban, psaData.account_reference, uid);
              await db.collection("failedWallets").doc(uid).delete().catch(() => { });
              return {
                status: "success",
                message: "Virtual account resolved from dedicated PSA NUBAN",
                accountReference: psaData.account_reference,
                accountNumber: psaData.nuban,
                bankName: psaData.bank_name || "Wema Bank PLC",
                bankCode: psaData.bank_code || "035",
              };
            }
          } catch (fetchErr) {
            logger.error("Failed to query PSA details on 035 fallback:", fetchErr);
          }
        }

        // Check if this is a retryable API error
        if (
          attempt < MAX_RETRIES &&
          (errorMsg.includes("timeout") ||
            errorMsg.includes("temporarily unavailable") ||
            errorMsg.includes("Validation error") ||
            errorMsg.includes("try again"))
        ) {
          const delay = calculateDelay(attempt);
          logger.info(`Retrying in ${delay}ms due to API error...`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          return makeRequestWithRetry(attempt + 1);
        }

        // Non-retryable API error or max retries reached
        throw new Error(`API Error: ${errorMsg}`);
      }
    } catch (error) {
      clearTimeout(timeout);

      if (error.name === "AbortError") {
        logger.warn(
          `Request timeout on attempt ${attempt + 1} for user ${uid} `,
          error,
        );

        if (attempt < MAX_RETRIES) {
          const delay = calculateDelay(attempt);
          logger.info(`Retrying in ${delay}ms after timeout: `, error);
          await new Promise((resolve) => setTimeout(resolve, delay));
          return makeRequestWithRetry(attempt + 1);
        }
      } else if (isRetryableError(error) && attempt < MAX_RETRIES) {
        logger.warn(
          `Retryable error on attempt ${attempt + 1}: `,
          error.message,
        );
        const delay = calculateDelay(attempt);
        logger.info(`Retrying in ${delay}ms...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        return makeRequestWithRetry(attempt + 1);
      }

      // Either not retryable or max retries reached
      logger.error(`Final error after ${attempt + 1} attempts:`, error);
      throw error;
    }
  };

  // Execute the request with retry logic
  try {
    return await makeRequestWithRetry();
  } catch (error) {
    if (error.name === "AbortError") {
      return {
        status: "error",
        message: "Request timed out after multiple attempts",
        error: error.message,
        attempts: MAX_RETRIES + 1,
      };
    }

    return {
      status: "error",
      message: "Failed to create wallet after multiple attempts ",
      error: error.message,
      attempts: MAX_RETRIES + 1,
    };
  }
};

//Cloudfunction to retry wallet creation failures
export const onUserWalletRetryTrigger = onDocumentWritten(
  {
    document: "failedWallets/{userId}",
    timeoutSeconds: 300, // Generous timeout for multiple Flutterwave API roundtrips
    memory: "512MiB",
  },
  async (event) => {
    const change = event.data;
    if (!change) {
      logger.warn("No data associated with the event");
      return null;
    }

    // 🛡️ Guard against deletion events:
    // If the document was deleted, change.after won't exist. Abort gracefully.
    if (!change.after.exists) {
      logger.info(`Cleanup: failedWallets document deleted for user.`);
      return null;
    }

    const beforeData = change.before.data() || {};
    const afterData = change.after.data() || {};
    const uid = event.params.userId;

    // 🛡️ CRITICAL LOOP SAFETY GUARD:
    // Only trigger if 'retryWalletCreation' changes from not-true (or undefined) to true.
    // This guarantees we don't cause an infinite trigger storm when we update the document.
    const isRetryRequested = afterData?.retryWalletCreation === true;
    const wasAlreadyRequested = beforeData?.retryWalletCreation === true;

    if (!isRetryRequested || wasAlreadyRequested) {
      // State has not transitioned; abort execution gracefully
      return null;
    }

    // 🛡️ NO WALLET CHECK: Verify they don't already have an active configured wallet reference
    // if (afterData.accountReference && afterData.accountNumber) {
    //   logger.info(
    //     `[Trigger] User ${uid} already has a fully complete wallet. Resetting trigger flag.`,
    //   );
    //   await db
    //     .collection("users")
    //     .doc(uid)
    //     .update({ retryWalletCreation: false });
    //   return null;
    // }

    logger.info(`⚡ Wallet retry database event triggered for user ${uid}`);

    try {
      // 1. Mark status as processing in database to block concurrent attempts
      await db.collection("failedWallets").doc(uid).update({
        walletStatus: "processing",
        walletError: null,
      });

      // 2. Extract registration params
      const email = afterData.email || afterData.email;
      const phonenumber = afterData.mobilenumber || afterData.phonenumber;
      const firstName = afterData.account_name.split(" ")[0];
      const lastName = afterData.account_name.split(" ")[1];
      const country = afterData.country;

      if (!email || !phonenumber || !firstName || !lastName) {
        throw new Error(
          "Missing required registration parameters on user document.",
        );
      }

      // 3. Create Flutterwave Subaccount
      const walletResult = await createWallet(
        email,
        phonenumber,
        firstName,
        lastName,
        country,
        uid,
      );

      if (walletResult && walletResult.status === "success") {
        logger.info(
          `[Trigger] Payout subaccount successfully created/synced for ${uid}`,
        );

        // 4. Create Static Virtual Account for local transfers (using the subaccount reference)
        const virtualResult = await createVirtualAccount(
          walletResult.accountReference,
          uid,
        );

        if (virtualResult && virtualResult.status === "success") {
          logger.info(
            `🎉 [Trigger] Subaccount and static virtual account fully configured for ${uid}`,
          );
          //delete that particular doc from failedWallets
          await db.collection("failedWallets").doc(uid).delete();
        } else {
          throw new Error(
            `Virtual static account setup failed: ${virtualResult.message}`,
          );
        }
      } else {
        throw new Error(
          `Subaccount wallet registration failed: ${walletResult?.message || "Unknown error"}`,
        );
      }
    } catch (error) {
      logger.error(
        `❌ [Trigger] Retry failed for user ${uid}: ${error.message}`,
      );

      // 6. Record failure to DB but clear trigger flag so we can trigger again in the future
      await db.collection("failedWallets").doc(uid).update({
        walletStatus: "failed",
        walletError: error.message,
        retryWalletCreation: false,
        lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    return null;
  },
);

//Fetch PSA(Wallets)
export const getWallets = async (email) => {
  //API timeout Controller
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 15000); // 15 seconds timeout

  try {
    const url = email
      ? `https://api.flutterwave.com/v3/payout-subaccounts?email=${encodeURIComponent(email.trim().toLowerCase())}`
      : "https://api.flutterwave.com/v3/payout-subaccounts";
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const info = await res.json();
    if (info.status === "success" && Array.isArray(info.data)) {
      const data = info.data;
      const userWallet = data.find((usr) => usr.email?.toLowerCase() === email?.toLowerCase()) || data[0];

      if (!userWallet)
        return {
          status: "error",
          message: "could not find user details in wallet search",
        };
      return {
        status: "success",
        message: "Wallet fetch successfully",
        accountReference: userWallet?.account_reference,
        barter_id: userWallet?.barter_id,
        accountNumber: userWallet?.nuban,
        bankName: userWallet?.bank_name || "Wema Bank PLC",
        bankCode: userWallet?.bank_code || "035",
        flw_psa_id: userWallet?.id,
      };
    } else {
      return { status: "error", message: "API error, Failed to fetch Wallets" };
    }
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error fetching wallets:", error);
    return { status: "error", message: "Failed to fetch wallets" };
  }
};

//Wallet Balances

export const fetchBalance = onCall(async (req, context) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = req.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid)
    return { status: "error", message: "Unauthorized request" };
  const userSnap = await db.collection("users").doc(uid).get();
  const userData = userSnap.exists ? userSnap.data() || {} : {};
  const accountReference = String(
    userData.accountReference || userData.account_reference || "",
  ).trim();
  if (!accountReference)
    return { status: "error", message: "Missing account reference" };
  logger.info(`fetching wallet balance for user ${uid} (${accountReference})`);
  const url = `https://api.flutterwave.com/v3/payout-subaccounts/${accountReference}/balances`;
  //API timeout Controller
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 10000); // 10 seconds timeout
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const response = await res.json();
    if (
      response?.status == "success" &&
      response?.message == "Subaccount balance fetched"
    ) {
      logger.info("wallet fetched", response);
      const balNaira = Number(response?.data?.available_balance || 0);
      const balKobo = toKobo(balNaira);
      // Synchronize both Naira and Kobo in DB
      await db.collection("users").doc(uid).update({
        walletBalance: balNaira,
        walletBalanceKobo: balKobo,
        lastBalanceCheck: admin.firestore.FieldValue.serverTimestamp(),
      });
      // return info to the clientside
      return {
        status: "success",
        walletBalance: balNaira,
        walletBalanceKobo: balKobo,
      };
    } else {
      logger.error(`unsuccessful wallet fetch because ${response.message}`);
      return { status: "error", message: response.message };
    }
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave Wallet fetch API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error fetching wallet balance:", error);
    return { status: "error", message: error.message };
  }
});

//Withdrawal
// export const withdraw = onCall(async (req, context) => {
//   const uid = req.auth.uid;
//   const payload = req.data;
//   if (!uid || !payload)
//     return { status: "error", message: "Unauthorized request" };
//   const { account_bank, account_number, amount, debit_subaccount } = payload;
//   if (!account_bank || !account_number || !amount || !debit_subaccount)
//     return { status: "error", message: "Missing some payloads" };
//   logger.info(`withdrawing to user's account ${account_number}`);
//   const url = `https://api.flutterwave.com/v3/transfers`;
//   //API timeout Controller
//   const controller = new AbortController();
//   const timeout = setTimeout(() => {
//     controller.abort();
//   }, 5000); // 5 seconds timeout
//   try {
//     const walletRef = db.collection("users").doc(uid);
//     await db.runTransaction(async (transaction) => {
//       const walletDoc = await transaction.get(walletRef);
//       if (!walletDoc.exists)
//         return { status: "error", message: "Can't identify user in the DB" };

//       const currentBalance = walletDoc.data().walletBalance;
//       console.log(walletDoc.data());
//       if (currentBalance < amount){
//          throw new Error("Insufficient wallet balance for withdrawal");
//       }
//     });
//     const res = await fetch(url, {
//       method: "POST",
//       headers: {
//         accept: "application/json",
//         Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
//         "Content-Type": "application/json",
//       },
//       body: JSON.stringify({
//         ...payload,
//         currency: "NGN",
//         debit_currency: "NGN",
//         reference: `PayWaka-${uid}-${Date.now()}`,
//       }),
//       signal: controller.signal, // Attached the abort signal
//     });
//     clearTimeout(timeout); // Clear the timeout if the request completes in time
//     const response = await res.json();
//     console.log("withdrawal Data: ", response);
//     if (
//       response?.status == "success" &&
//       response?.message == "Transfer Queued Successfully"
//     ) {
//       logger.info("withdrawal pending", response);
//       //insert to DB"
//       await db
//         .collection("users")
//         .doc(uid)
//         .update({
//           walletBalance: admin.firestore.FieldValue.increment(-amount),
//         });
//       await db
//         .collection("users")
//         .doc(uid)
//         .collection("Transactions")
//         .doc(response?.data?.reference)
//         .set({
//           ...response.data,
//           status: "pending", // Mark as pending until confirmed by webhook
//           tx_ref: response.data.reference,
//           transactionType: "withdrawal",
//         });
//       // return info to the clientside
//       return {
//         status: "success",
//         message: "Transfer Pending",
//       };
//     } else {
//       await db
//         .collection("users")
//         .doc(uid)
//         .collection("Transactions")
//         .doc(response?.data?.reference)
//         .set({
//           ...response.data,
//           tx_ref: response.data.reference, //To make implementation uniform especially for webHook Idempotency check
//           transactionType: "withdrawal",
//         });
//       console.log("unsuccessful wallet withdrawal", response);
//       return { status: "error", message: response.message, response };
//     }
//   } catch (error) {
//     if(error.message === "Insufficient wallet balance for withdrawal") {
//       logger.error("Error withdrawing from wallet balance:", error);
//       return { status: "error", message: error.message };
//     }
//     else if (error.name === "AbortError") {
//       logger.error(
//         "🔥 Timeout: Flutterwave Wallet withdrawal API took too long to respond: ",
//         error,
//       );
//       return { status: "error", message: "Request timed out" };
//     }
//     logger.error("Error withdrawing from wallet balance:", error);
//     return { status: "error", message: "Sorry an error occured" };
//   }
// });

// =========================================================================
// WITHDRAWAL ENGINE (EXTERNAL BANK TRANSFERS WITH TIERED PROCESSOR FEE)
// =========================================================================
export const withdraw = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (req) => {
    const uid = req.auth?.uid;
    const payload = req.data;
    if (!uid || !payload) {
      throw new HttpsError("unauthenticated", "Authentication required for withdrawal.");
    }

    const {
      account_bank,
      account_number,
      amount,
      pin,
      narration,
      bankName,
      accountHolder,
      idempotencyKey,
    } = payload;
    if (!account_bank || !account_number || !amount) {
      throw new HttpsError("invalid-argument", "Missing required transfer parameters.");
    }

    // 1. PIN Security Verification
    await verifyUserPinCore(uid, pin);

    // 2. Monetary & Integer Kobo Validation
    const amountKobo = toKobo(amount);
    assertWholeNairaKobo(amountKobo);
    const amountNaira = toNairaNumber(amountKobo);

    const feeKobo = calculateExternalTransferFeeKobo(amountKobo);
    const feeNaira = toNairaNumber(feeKobo);

    const totalDebitKobo = amountKobo + feeKobo;
    const totalDebitNaira = toNairaNumber(totalDebitKobo);

    const userRef = db.collection("users").doc(uid);

    // 2b. Authoritative Server-Side PSA Ownership Resolution (NEVER trust client debit_subaccount)
    const preUserSnap = await userRef.get();
    if (!preUserSnap.exists) {
      throw new HttpsError("not-found", "User account not found.");
    }
    const preUserData = preUserSnap.data() || {};
    assertAccountNotFrozen(preUserData);
    const serverDebitSubaccount = String(
      preUserData.accountReference || preUserData.account_reference || "",
    ).trim();
    if (!serverDebitSubaccount) {
      throw new HttpsError(
        "failed-precondition",
        "Your PayWaka wallet is not provisioned for bank withdrawals.",
      );
    }

    // 3. Uniform PayWaka References (deterministic when client supplies idempotencyKey)
    const cleanIdempKey = typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
    let reference;
    let feeRef;
    if (cleanIdempKey) {
      const idempHash = crypto
        .createHash("sha256")
        .update(`${uid}:WITHDRAWAL:${cleanIdempKey}`)
        .digest("hex");
      reference = `pwkwd${idempHash.slice(0, 18)}`;
      feeRef = `pwkfe${idempHash.slice(18, 36)}`;
    } else {
      reference = generatePaywakaRef("default");
      feeRef = generatePaywakaRef("fee");
    }

    const refLockDoc = db.collection("transfer_references").doc(reference);

    // 4. Reserve Reference in transfer_references collection for idempotency & O(1) webhook lookup
    try {
      await refLockDoc.create({
        reference,
        type: "WITHDRAWAL",
        uid,
        senderUid: uid,
        feeRef,
        debit_subaccount: serverDebitSubaccount,
        amountKobo,
        feeKobo,
        totalDebitKobo,
        status: "RESERVED",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (e) {
      if (e.code === 6 || e.message?.includes("already exists")) {
        const [existingRefSnap, existingTxSnap] = await Promise.all([
          refLockDoc.get(),
          userRef.collection("Transactions").doc(reference).get(),
        ]);
        const existingRefData = existingRefSnap.exists ? existingRefSnap.data() || {} : {};
        const existingTxData = existingTxSnap.exists ? existingTxSnap.data() || {} : {};
        const existingStatus = String(
          existingTxData.status || existingRefData.status || "PENDING",
        ).toUpperCase();
        if (cleanIdempKey && (!existingRefData.uid || existingRefData.uid === uid)) {
          return {
            status: existingStatus === "FAILED" ? "error" : "success",
            duplicate: true,
            gatewayStatus: existingStatus,
            message:
              existingStatus === "FAILED"
                ? existingTxData.failureReason || "Transfer was declined by payment processor"
                : "Transfer request already processed.",
            reference,
            feeRef: existingRefData.feeRef || feeRef,
            narration: existingTxData.narration || reference,
            title: existingTxData.title || "Bank Transfer",
            amount: existingTxData.amount || amountNaira,
            fee: existingTxData.fee || feeNaira,
            totalDebit: existingTxData.totalDebit || totalDebitNaira,
          };
        }
        throw new HttpsError("already-exists", "This transfer reference is already being processed.");
      }
      throw e;
    }

    // 5. Pre-check live PSA balance from Flutterwave before debiting
    try {
      const flwSec = FLW_SECRET_KEY.value();
      const psaBalRes = await fetch(
        `https://api.flutterwave.com/v3/payout-subaccounts/${encodeURIComponent(serverDebitSubaccount)}/balances?currency=NGN`,
        {
          headers: {
            Authorization: `Bearer ${flwSec}`,
            Accept: "application/json",
          },
        }
      );
      if (psaBalRes.ok) {
        const psaBalData = await psaBalRes.json();
        const availablePsaNaira = Number(psaBalData?.data?.available_balance || 0);
        if (availablePsaNaira < totalDebitNaira) {
          await refLockDoc.delete().catch(() => { });
          throw new HttpsError(
            "failed-precondition",
            `Insufficient PSA wallet balance. Your Flutterwave PSA has ₦${availablePsaNaira.toLocaleString()}, but ₦${totalDebitNaira.toLocaleString()} (including ₦${feeNaira} fee) is required.`
          );
        }
      }
    } catch (psaErr) {
      if (psaErr instanceof HttpsError) throw psaErr;
      logger.warn("PSA live balance check bypassed/errored:", psaErr.message);
    }

    // 6. Atomic Firestore Debit of (amount + fee) & Capture Sender Name
    let senderName = "PayWaka User";
    try {
      await db.runTransaction(async (t) => {
        const userDoc = await t.get(userRef);
        if (!userDoc.exists) throw new HttpsError("not-found", "User account not found.");
        const uData = userDoc.data() || {};
        const txAccountRef = String(
          uData.accountReference || uData.account_reference || "",
        ).trim();
        if (!txAccountRef || txAccountRef !== serverDebitSubaccount) {
          throw new HttpsError(
            "failed-precondition",
            "Wallet subaccount ownership verification failed.",
          );
        }
        senderName =
          `${uData.firstName || ""} ${uData.lastName || ""}`.trim() ||
          uData.displayName ||
          uData.userName ||
          "PayWaka User";

        const currentBalKobo = uData.walletBalanceKobo ?? toKobo(uData.walletBalance || 0);
        if (currentBalKobo < totalDebitKobo) {
          throw new HttpsError(
            "failed-precondition",
            `Insufficient wallet balance. Total required: ₦${totalDebitNaira.toLocaleString()} (Amount: ₦${amountNaira.toLocaleString()} + Fee: ₦${feeNaira.toLocaleString()}).`
          );
        }
        t.update(userRef, {
          walletBalance: admin.firestore.FieldValue.increment(-totalDebitNaira),
          walletBalanceKobo: admin.firestore.FieldValue.increment(-totalDebitKobo),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
    } catch (debitErr) {
      await refLockDoc.delete().catch(() => { });
      throw debitErr;
    }

    // 7. Write Initial Pending Transaction Documents (Main Tx + Fee Slip + Upper-Level Registry)
    const now = admin.firestore.FieldValue.serverTimestamp();
    const isoNow = new Date().toISOString();

    const cleanRecipientName = String(accountHolder || "").trim();
    const cleanBankName = String(bankName || "").trim();
    const recipientDisplay = cleanRecipientName || cleanBankName || account_number;
    const txTitle = `Transfer to ${recipientDisplay}`;

    const cleanUserNarration = String(narration || "").trim();
    const finalNarration = cleanUserNarration
      ? (cleanUserNarration.includes(reference) ? cleanUserNarration : `${cleanUserNarration} | ${reference}`)
      : `Transfer to ${recipientDisplay} | ${reference}`;

    const mainTxDoc = userRef.collection("Transactions").doc(reference);
    const feeTxDoc = userRef.collection("Transactions").doc(feeRef);

    const initialTxData = stripUndefined({
      tx_ref: reference,
      reference,
      feeRef,
      userId: uid,
      uid,
      senderUid: uid,
      senderName,
      recipientName: cleanRecipientName || recipientDisplay,
      accountHolder: cleanRecipientName || recipientDisplay,
      bankName: cleanBankName || "Destination Bank",
      recipientBankName: cleanBankName || "Destination Bank",
      recipientAccountNumber: String(account_number),
      amount: amountNaira,
      amountKobo,
      fee: feeNaira,
      feeKobo,
      totalDebit: totalDebitNaira,
      totalDebitKobo,
      account_bank,
      account_number: String(account_number),
      debit_subaccount: serverDebitSubaccount,
      title: txTitle,
      narration: finalNarration,
      type: "outflow",
      category: "Withdrawal",
      transactionType: "withdrawal",
      isP2P: false,
      status: "PENDING",
      createdAt: now,
      created_at: isoNow,
      updatedAt: now,
    });

    const feeTxData = stripUndefined({
      tx_ref: feeRef,
      reference: feeRef,
      parentTxRef: reference,
      userId: uid,
      uid,
      senderUid: uid,
      senderName,
      recipientName: "Payment Processor Gateway",
      title: "Payment Processor Fee",
      amount: feeNaira,
      amountKobo: feeKobo,
      type: "outflow",
      category: "Fee",
      transactionType: "fee",
      narration: `Payment Processor Fee | ${reference}`,
      isProcessorFeeSlip: true,
      isP2P: false,
      status: "PENDING",
      createdAt: now,
      created_at: isoNow,
      updatedAt: now,
    });

    await Promise.all([
      mainTxDoc.set(initialTxData),
      feeTxDoc.set(feeTxData),
      writeUpperLevelTransaction(reference, initialTxData),
      writeUpperLevelTransaction(feeRef, feeTxData),
    ]);

    // 8. Call Flutterwave Transfers API with clean amount and reference in narration
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000); // 20s timeout

    try {
      const flwRes = await fetch("https://api.flutterwave.com/v3/transfers", {
        method: "POST",
        headers: {
          accept: "application/json",
          Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          account_bank,
          account_number,
          amount: amountNaira,
          debit_subaccount: serverDebitSubaccount,
          narration: finalNarration,
          currency: "NGN",
          debit_currency: "NGN",
          reference,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const response = await flwRes.json();
      logger.info(`Withdrawal response for ${reference}:`, response);

      const flwRawStatus = String(response?.data?.status || "").toUpperCase();
      const isQueued =
        response?.status === "success" &&
        (response?.message === "Transfer Queued Successfully" ||
          flwRawStatus === "NEW" ||
          flwRawStatus === "PENDING" ||
          flwRawStatus === "SUCCESSFUL");

      if (isQueued) {
        const resolvedInitialStatus = flwRawStatus === "SUCCESSFUL" ? "SUCCESSFUL" : "PENDING";
        const flwPatch = stripUndefined({
          ...response.data,
          tx_ref: reference,
          reference,
          flwTransferId: response?.data?.id || null,
          recipientName: initialTxData.recipientName,
          accountHolder: initialTxData.accountHolder,
          bankName: initialTxData.bankName,
          recipientBankName: initialTxData.recipientBankName,
          title: initialTxData.title,
          narration: finalNarration,
          fee: feeNaira,
          status: resolvedInitialStatus,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        await Promise.all([
          mainTxDoc.set(flwPatch, { merge: true }),
          feeTxDoc.set({ status: "SUCCESSFUL", updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }),
          refLockDoc.set({ status: resolvedInitialStatus, flwData: response.data }, { merge: true }),
          writeUpperLevelTransaction(reference, { ...initialTxData, ...flwPatch }),
          writeUpperLevelTransaction(feeRef, { ...feeTxData, status: "SUCCESSFUL" }),
        ]);

        return {
          status: "success",
          gatewayStatus: resolvedInitialStatus,
          message: "Transfer Queued Successfully",
          reference,
          feeRef,
          narration: finalNarration,
          title: txTitle,
          amount: amountNaira,
          fee: feeNaira,
          totalDebit: totalDebitNaira,
        };
      }

      // If Flutterwave rejected outright -> refund immediately
      logger.error(`Flutterwave outright rejected transfer ${reference}:`, response);
      await userRef.update({
        walletBalance: admin.firestore.FieldValue.increment(totalDebitNaira),
        walletBalanceKobo: admin.firestore.FieldValue.increment(totalDebitKobo),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      const failureReason = response?.message || "Transfer was declined by payment processor";
      await Promise.all([
        mainTxDoc.set({ status: "FAILED", failureReason, refunded: true, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }),
        feeTxDoc.set({ status: "FAILED", failureReason, refunded: true, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }),
        refLockDoc.set({ status: "FAILED", failureReason }, { merge: true }),
        writeUpperLevelTransaction(reference, { ...initialTxData, status: "FAILED", failureReason, refunded: true }),
        writeUpperLevelTransaction(feeRef, { ...feeTxData, status: "FAILED", failureReason, refunded: true }),
      ]);

      await notifyUserSafe({
        uid,
        title: "Transfer Failed & Refunded",
        message: `Your ₦${amountNaira.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} bank transfer was declined and refunded to your wallet.`,
        type: "alert",
        category: "transfer",
        details: `Ref: ${reference}`,
        link: "/wallet",
      });

      return {
        status: "error",
        message: failureReason,
        refunded: true,
      };
    } catch (fetchErr) {
      clearTimeout(timeout);
      if (fetchErr.name === "AbortError") {
        logger.warn(`Transfer ${reference} timed out. Leaving in PENDING for webhook / reconciliation.`);
        await Promise.all([
          mainTxDoc.set({ failureReason: "Request timed out, awaiting webhook confirmation" }, { merge: true }),
          writeUpperLevelTransaction(reference, { ...initialTxData, failureReason: "Request timed out, awaiting webhook confirmation" }),
        ]);
        return {
          status: "pending",
          message: "Transfer initiated but gateway response timed out. Please check status shortly.",
          reference,
          feeRef,
          narration: finalNarration,
        };
      }

      // Unexpected error before submission: refund safely
      logger.error(`Network error on transfer ${reference}:`, fetchErr);
      await userRef.update({
        walletBalance: admin.firestore.FieldValue.increment(totalDebitNaira),
        walletBalanceKobo: admin.firestore.FieldValue.increment(totalDebitKobo),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      await Promise.all([
        mainTxDoc.set({ status: "FAILED", failureReason: fetchErr.message, refunded: true }, { merge: true }),
        feeTxDoc.set({ status: "FAILED", failureReason: fetchErr.message, refunded: true }, { merge: true }),
        refLockDoc.set({ status: "FAILED", failureReason: fetchErr.message }, { merge: true }),
        writeUpperLevelTransaction(reference, { ...initialTxData, status: "FAILED", failureReason: fetchErr.message, refunded: true }),
        writeUpperLevelTransaction(feeRef, { ...feeTxData, status: "FAILED", failureReason: fetchErr.message, refunded: true }),
      ]);
      return {
        status: "error",
        message: "Failed to communicate with payment processor. Your wallet has been refunded.",
        refunded: true,
      };
    }
  }
);

// =========================================================================
// RECIPIENT RESOLUTION & P2P WALLET TRANSFER (₦0 FEE VIA BARTER ID)
// =========================================================================
export const resolvePaywakaRecipient = onCall({ cors: true }, async (req) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = req.auth?.uid || (isEmulator ? "dev_caller" : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const rawIdentifier = String(req.data?.identifier || "").trim();
  if (!rawIdentifier) {
    throw new HttpsError("invalid-argument", "Please enter a Barter ID, username, phone number, or email.");
  }

  const cleanNoAt = rawIdentifier.replace(/^@/, "").trim();
  const lower = cleanNoAt.toLowerCase();
  const title = cleanNoAt.charAt(0).toUpperCase() + cleanNoAt.slice(1).toLowerCase();

  let recipientDoc = null;

  // 1. Query by Barter ID
  let qSnap = await db.collection("users").where("barter_id", "==", rawIdentifier).limit(1).get();
  if (qSnap.empty) qSnap = await db.collection("users").where("barterID", "==", rawIdentifier).limit(1).get();

  // 2. Query by userName (exact, lowercase, TitleCase)
  if (qSnap.empty) qSnap = await db.collection("users").where("userName", "==", cleanNoAt).limit(1).get();
  if (qSnap.empty) qSnap = await db.collection("users").where("userName", "==", lower).limit(1).get();
  if (qSnap.empty) qSnap = await db.collection("users").where("userName", "==", title).limit(1).get();

  // 3. Query by displayName
  if (qSnap.empty) qSnap = await db.collection("users").where("displayName", "==", cleanNoAt).limit(1).get();

  // 4. Query by firstName
  if (qSnap.empty) qSnap = await db.collection("users").where("firstName", "==", cleanNoAt).limit(1).get();
  if (qSnap.empty) qSnap = await db.collection("users").where("firstName", "==", title).limit(1).get();

  // 5. Query by email / userEmail
  if (qSnap.empty && rawIdentifier.includes("@")) {
    qSnap = await db.collection("users").where("email", "==", lower).limit(1).get();
    if (qSnap.empty) qSnap = await db.collection("users").where("userEmail", "==", lower).limit(1).get();
  }

  // 6. Query by phone / phonenumber / phoneNumber / userPhone
  if (qSnap.empty) {
    qSnap = await db.collection("users").where("phonenumber", "==", rawIdentifier).limit(1).get();
    if (qSnap.empty) qSnap = await db.collection("users").where("phoneNumber", "==", rawIdentifier).limit(1).get();
    if (qSnap.empty) qSnap = await db.collection("users").where("userPhone", "==", rawIdentifier).limit(1).get();
  }

  // 7. Case-insensitive fallback scan if direct equality queries missed
  if (qSnap.empty) {
    const recentUsers = await db.collection("users").limit(100).get();
    for (const d of recentUsers.docs) {
      const u = d.data();
      const uName = String(u.userName || "").toLowerCase();
      const fName = String(u.firstName || "").toLowerCase();
      const dName = String(u.displayName || "").toLowerCase();
      const mail = String(u.email || u.userEmail || "").toLowerCase();
      const bId = String(u.barter_id || u.barterID || "");
      const ph = String(u.phonenumber || u.phoneNumber || u.userPhone || "");

      if (
        (uName && uName === lower) ||
        (fName && fName === lower) ||
        (dName && dName === lower) ||
        (mail && mail === lower) ||
        (bId && bId === rawIdentifier) ||
        (ph && ph === rawIdentifier)
      ) {
        recipientDoc = d;
        break;
      }
    }
  } else {
    recipientDoc = qSnap.docs[0];
  }

  if (!recipientDoc) {
    return { status: "not_found", message: "PayWaka user not found. Please verify the Barter ID or username." };
  }

  const recipientUid = recipientDoc.id;

  if (recipientUid === callerUid && !isEmulator) {
    throw new HttpsError("invalid-argument", "You cannot transfer funds to your own wallet.");
  }

  const rData = recipientDoc.data();
  let barterId = rData.barter_id || rData.barterID;

  // Auto-heal missing barter_id if user has an active PSA on Flutterwave
  if (!barterId && (rData.email || rData.userEmail)) {
    try {
      const existing = await getWallets(rData.email || rData.userEmail);
      if (existing?.status === "success" && existing.barter_id) {
        barterId = existing.barter_id;
        await recipientDoc.ref.update({
          barter_id: barterId,
          barterID: barterId,
          accountReference: existing.accountReference || rData.accountReference || "",
          accountNumber: existing.accountNumber || rData.accountNumber || "",
        });
      }
    } catch (_) { }
  }

  if (!barterId) {
    throw new HttpsError("failed-precondition", "Recipient has not activated their PayWaka wallet yet.");
  }

  const fullName = `${rData.firstName || ""} ${rData.lastName || ""}`.trim() || rData.displayName || rData.userName || "PayWaka User";

  return {
    status: "success",
    recipient: {
      uid: recipientUid,
      fullName,
      userName: rData.userName || "",
      barter_id: barterId,
      photoURL: rData.photoURL || null,
    },
  };
});

export const transferPaywakaP2P = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (req) => {
    const senderUid = req.auth?.uid;
    const payload = req.data;
    if (!senderUid || !payload) {
      throw new HttpsError("unauthenticated", "Authentication required for P2P transfer.");
    }

    const { recipientBarterId, recipientUid, amount, pin, narration } = payload;
    if ((!recipientBarterId && !recipientUid) || !amount) {
      throw new HttpsError("invalid-argument", "Missing recipient or transfer amount.");
    }

    // 1. PIN verification
    await verifyUserPinCore(senderUid, pin);

    // 2. Kobo Arithmetic & Validation
    const amountKobo = toKobo(amount);
    assertWholeNairaKobo(amountKobo);
    const amountNaira = toNairaNumber(amountKobo);

    // 3. Resolve Sender Profile & PSA Details
    const senderRef = db.collection("users").doc(senderUid);
    const senderDoc = await senderRef.get();
    if (!senderDoc.exists) throw new HttpsError("not-found", "Sender profile not found.");
    const senderData = senderDoc.data();
    assertAccountNotFrozen(senderData);

    if (!senderData.accountReference) {
      throw new HttpsError("failed-precondition", "Your PayWaka wallet is not active for transfers.");
    }

    // 4. Resolve Recipient Profile
    let recipientRef = null;
    let rData = null;
    let targetBarterId = recipientBarterId;

    if (recipientUid) {
      if (recipientUid === senderUid) {
        throw new HttpsError("invalid-argument", "You cannot transfer funds to yourself.");
      }
      recipientRef = db.collection("users").doc(recipientUid);
      const rSnap = await recipientRef.get();
      if (!rSnap.exists) throw new HttpsError("not-found", "Recipient account not found.");
      rData = rSnap.data();
      targetBarterId = rData.barter_id || rData.barterID || targetBarterId;
    } else {
      let qSnap = await db.collection("users").where("barter_id", "==", recipientBarterId).limit(1).get();
      if (qSnap.empty) {
        qSnap = await db.collection("users").where("barterID", "==", recipientBarterId).limit(1).get();
      }
      if (qSnap.empty) {
        throw new HttpsError("not-found", "Recipient Barter ID not found in PayWaka registry.");
      }
      recipientRef = qSnap.docs[0].ref;
      if (recipientRef.id === senderUid) {
        throw new HttpsError("invalid-argument", "You cannot transfer funds to yourself.");
      }
      rData = qSnap.docs[0].data();
      targetBarterId = rData.barter_id || rData.barterID;
    }

    if (!targetBarterId) {
      throw new HttpsError("failed-precondition", "Recipient wallet is missing a valid Barter ID.");
    }

    // Uniform P2P reference format: pwkp2p{YYYYMMDD}{random digits}
    const reference = generatePaywakaRef("p2p");
    const refLockDoc = db.collection("transfer_references").doc(reference);

    // Strictly user-defined P2P narration; fallback to reference if blank
    const finalNarration = String(narration || "").trim() || reference;

    const senderName =
      `${senderData.firstName || ""} ${senderData.lastName || ""}`.trim() ||
      senderData.displayName ||
      senderData.userName ||
      "PayWaka User";
    const senderUserName = senderData.userName || "";
    const senderBarterId = senderData.barter_id || senderData.barterID || "";

    const recipientName =
      `${rData.firstName || ""} ${rData.lastName || ""}`.trim() ||
      rData.displayName ||
      rData.userName ||
      "PayWaka Recipient";
    const recipientUserName = rData.userName || "";

    // 5. Idempotency reservation
    try {
      await refLockDoc.create({
        reference,
        type: "P2P",
        uid: senderUid,
        senderUid,
        senderName,
        senderUserName,
        senderBarterId,
        recipientUid: recipientRef.id,
        recipientName,
        recipientUserName,
        recipientBarterId: targetBarterId,
        amountKobo,
        feeKobo: 0,
        narration: finalNarration,
        status: "RESERVED",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (e) {
      if (e.code === 6 || e.message?.includes("already exists")) {
        throw new HttpsError("already-exists", "This P2P transfer is already being processed.");
      }
      throw e;
    }

    // 6. Pre-check live PSA balance
    try {
      const flwSec = FLW_SECRET_KEY.value();
      const psaBalRes = await fetch(
        `https://api.flutterwave.com/v3/payout-subaccounts/${senderData.accountReference}/balances?currency=NGN`,
        {
          headers: {
            Authorization: `Bearer ${flwSec}`,
            Accept: "application/json",
          },
        }
      );
      if (psaBalRes.ok) {
        const psaBalData = await psaBalRes.json();
        const availablePsaNaira = Number(psaBalData?.data?.available_balance || 0);
        if (availablePsaNaira < amountNaira) {
          await refLockDoc.delete().catch(() => { });
          throw new HttpsError(
            "failed-precondition",
            `Insufficient wallet balance. Available: ₦${availablePsaNaira.toLocaleString()}, Required: ₦${amountNaira.toLocaleString()}`
          );
        }
      }
    } catch (psaErr) {
      if (psaErr instanceof HttpsError) throw psaErr;
      logger.warn("PSA balance pre-check skipped/errored for P2P:", psaErr.message);
    }

    // 7. Atomic sender debit
    try {
      await db.runTransaction(async (t) => {
        const sSnap = await t.get(senderRef);
        const curKobo = sSnap.data().walletBalanceKobo ?? toKobo(sSnap.data().walletBalance || 0);
        if (curKobo < amountKobo) {
          throw new HttpsError(
            "failed-precondition",
            `Insufficient wallet balance. Available: ₦${toNairaNumber(curKobo).toLocaleString()}`
          );
        }
        t.update(senderRef, {
          walletBalance: admin.firestore.FieldValue.increment(-amountNaira),
          walletBalanceKobo: admin.firestore.FieldValue.increment(-amountKobo),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
    } catch (debitErr) {
      await refLockDoc.delete().catch(() => { });
      throw debitErr;
    }

    // 8. Execute Flutterwave transfer using barter_id and debit_subaccount (₦0 fee)
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    try {
      const flwRes = await fetch("https://api.flutterwave.com/v3/transfers", {
        method: "POST",
        headers: {
          accept: "application/json",
          Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          account_bank: "flutterwave",
          account_number: targetBarterId,
          amount: amountNaira,
          debit_subaccount: senderData.accountReference,
          narration: finalNarration,
          currency: "NGN",
          debit_currency: "NGN",
          reference,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const response = await flwRes.json();
      logger.info(`P2P Transfer response for ${reference}:`, response);

      const isQueuedOrSuccess =
        response?.status === "success" ||
        response?.data?.status === "NEW" ||
        response?.data?.status === "PENDING" ||
        response?.data?.status === "SUCCESSFUL";

      if (isQueuedOrSuccess) {
        const now = admin.firestore.FieldValue.serverTimestamp();
        const isoNow = new Date().toISOString();

        const senderTxData = stripUndefined({
          tx_ref: reference,
          reference,
          flwTransferId: response?.data?.id || null,
          userId: senderUid,
          uid: senderUid,
          amount: amountNaira,
          amountKobo,
          fee: 0,
          feeKobo: 0,
          type: "outflow",
          category: "Transfer",
          transactionType: "transfer",
          isP2P: true,
          title: `Transfer to ${recipientName}`,
          senderUid,
          senderName,
          senderUserName,
          senderBarterId,
          recipientUid: recipientRef.id,
          recipientName,
          recipientUserName,
          recipientBarterId: targetBarterId,
          recipientBankName: "PayWaka Wallet",
          bankName: "PayWaka Wallet",
          recipientAccountNumber: targetBarterId,
          accountNumber: targetBarterId,
          narration: finalNarration,
          status: "SUCCESSFUL",
          createdAt: now,
          created_at: isoNow,
          updatedAt: now,
        });

        const recipientTxData = stripUndefined({
          tx_ref: reference,
          reference,
          flwTransferId: response?.data?.id || null,
          userId: recipientRef.id,
          uid: recipientRef.id,
          amount: amountNaira,
          amountKobo,
          fee: 0,
          feeKobo: 0,
          type: "inflow",
          category: "Wallet Funding",
          transactionType: "transfer",
          isP2P: true,
          title: `Transfer from ${senderName}`,
          senderUid,
          senderName,
          senderUserName,
          senderBarterId,
          senderBankName: "PayWaka Wallet",
          recipientUid: recipientRef.id,
          recipientName,
          recipientUserName,
          recipientBarterId: targetBarterId,
          recipientBankName: "PayWaka Wallet",
          bankName: "PayWaka Wallet",
          recipientAccountNumber: targetBarterId,
          narration: finalNarration,
          status: "SUCCESSFUL",
          createdAt: now,
          created_at: isoNow,
          updatedAt: now,
        });

        // Credit recipient wallet in Firestore + write sender, recipient, lock & upper-level audit records
        await Promise.all([
          recipientRef.update({
            walletBalance: admin.firestore.FieldValue.increment(amountNaira),
            walletBalanceKobo: admin.firestore.FieldValue.increment(amountKobo),
            updatedAt: now,
          }),
          senderRef.collection("Transactions").doc(reference).set(senderTxData),
          recipientRef.collection("Transactions").doc(reference).set(recipientTxData),
          refLockDoc.set({ status: "SUCCESSFUL", flwData: response.data }, { merge: true }),
          writeUpperLevelTransaction(reference, {
            ...senderTxData,
            senderTitle: `Transfer to ${recipientName}`,
            recipientTitle: `Transfer from ${senderName}`,
            flwData: response.data || null,
          }),
        ]);

        await Promise.allSettled([
          notifyUserSafe({
            uid: senderUid,
            title: "Transfer Sent",
            message: `You sent ₦${amountNaira.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} to ${recipientName}.`,
            type: "success",
            category: "transfer",
            details: `Ref: ${reference}`,
            link: `/Receipts/${reference}/${senderUid}`,
          }),
          notifyUserSafe({
            uid: recipientRef.id,
            title: "Money Received",
            message: `${senderName} sent you ₦${amountNaira.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} via PayWaka P2P.`,
            type: "success",
            category: "wallet",
            details: `Ref: ${reference}`,
            link: `/Receipts/${reference}/${recipientRef.id}`,
          }),
        ]);

        return {
          status: "success",
          message: `₦${amountNaira.toLocaleString()} transferred successfully to ${recipientName}!`,
          reference,
          amount: amountNaira,
          fee: 0,
          narration: finalNarration,
          title: `Transfer to ${recipientName}`,
          senderName,
          recipientName,
          recipientUserName,
          recipientBarterId: targetBarterId,
        };
      }

      // Rejection by Flutterwave -> refund sender
      logger.error(`P2P outright rejected: ${reference}:`, response);
      await senderRef.update({
        walletBalance: admin.firestore.FieldValue.increment(amountNaira),
        walletBalanceKobo: admin.firestore.FieldValue.increment(amountKobo),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      const failReason = response?.message || "Transfer was declined by payment network.";
      const failedP2PData = stripUndefined({
        tx_ref: reference,
        reference,
        userId: senderUid,
        uid: senderUid,
        senderUid,
        senderName,
        senderUserName,
        senderBarterId,
        recipientUid: recipientRef.id,
        recipientName,
        recipientUserName,
        recipientBarterId: targetBarterId,
        title: `Transfer to ${recipientName}`,
        narration: finalNarration,
        amount: amountNaira,
        fee: 0,
        status: "FAILED",
        failureReason: failReason,
        refunded: true,
        isP2P: true,
        category: "Transfer",
        type: "outflow",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        created_at: new Date().toISOString(),
      });
      await Promise.all([
        senderRef.collection("Transactions").doc(reference).set(failedP2PData),
        refLockDoc.set({ status: "FAILED", failureReason: failReason }, { merge: true }),
        writeUpperLevelTransaction(reference, failedP2PData),
      ]);

      return {
        status: "error",
        message: failReason,
        refunded: true,
      };
    } catch (fetchErr) {
      clearTimeout(timeout);
      logger.error(`P2P Fetch error for ${reference}:`, fetchErr);
      if (fetchErr.name === "AbortError") {
        return {
          status: "pending",
          message: "Transfer initiated but gateway response timed out. Please check your transaction history shortly.",
          reference,
          narration: finalNarration,
        };
      }
      // Refund sender on unexpected network failure before submission
      await senderRef.update({
        walletBalance: admin.firestore.FieldValue.increment(amountNaira),
        walletBalanceKobo: admin.firestore.FieldValue.increment(amountKobo),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      await Promise.all([
        refLockDoc.set({ status: "FAILED", failureReason: fetchErr.message }, { merge: true }),
        writeUpperLevelTransaction(reference, {
          userId: senderUid,
          uid: senderUid,
          senderUid,
          senderName,
          recipientUid: recipientRef.id,
          recipientName,
          isP2P: true,
          status: "FAILED",
          failureReason: fetchErr.message,
          refunded: true,
        }),
      ]);
      return {
        status: "error",
        message: "Network error occurred while communicating with Flutterwave. Your wallet has been refunded.",
        refunded: true,
      };
    }
  }
);

// =========================================================================
// GATEWAY STATUS VERIFICATION & WALLET RETRY
// =========================================================================
export const verifyWithdrawalStatus = onCall({ cors: true }, async (req) => {
  const uid = req.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const reference = String(req.data?.reference || "").trim();
  if (!reference) {
    throw new HttpsError("invalid-argument", "Missing transfer reference.");
  }

  const txDocRef = db.collection("users").doc(uid).collection("Transactions").doc(reference);
  const txDoc = await txDocRef.get();
  if (!txDoc.exists) {
    throw new HttpsError("not-found", "Transaction record not found.");
  }

  const txData = txDoc.data();
  const flwSecKey = FLW_SECRET_KEY.value();
  try {
    const res = await fetch(`https://api.flutterwave.com/v3/transfers?reference=${encodeURIComponent(reference)}`, {
      headers: {
        Authorization: `Bearer ${flwSecKey}`,
        Accept: "application/json",
      },
    });

    const result = await res.json();
    logger.info(`Transfer verification query for ${reference}:`, result);

    let flwTransfer = null;
    if (result.status === "success" && Array.isArray(result.data) && result.data.length > 0) {
      flwTransfer = result.data[0];
    } else if (result.status === "success" && result.data && !Array.isArray(result.data)) {
      flwTransfer = result.data;
    }

    if (!flwTransfer) {
      return {
        status: txData.status || "PENDING",
        message: "No updated gateway status found yet. Transfer is still processing.",
        txData,
      };
    }

    const flwStatus = String(flwTransfer.status || "").toUpperCase();
    const isSuccess = flwStatus === "SUCCESSFUL";
    const isFailed = flwStatus === "FAILED" || flwStatus === "CANCELLED";

    let transitionOutcome = null;
    if (isSuccess || isFailed) {
      await db.runTransaction(async (t) => {
        const userRef = db.collection("users").doc(uid);
        const latestTxSnap = await t.get(txDocRef);
        if (!latestTxSnap.exists) return;
        const latest = latestTxSnap.data() || {};
        const latestStatusUpper = String(latest.status || "").toUpperCase();

        if (["SUCCESSFUL", "FAILED", "CANCELLED"].includes(latestStatusUpper)) {
          return;
        }

        if (isSuccess) {
          transitionOutcome = { type: "success", amount: Number(latest.amount || 0) };
          const patch = {
            status: "SUCCESSFUL",
            flwData: flwTransfer,
            flwTransferId: flwTransfer.id || null,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          };
          t.update(txDocRef, patch);
          t.set(db.collection("transfer_references").doc(reference), { status: "SUCCESSFUL", flwData: flwTransfer }, { merge: true });
          await writeUpperLevelTransaction(reference, { ...latest, ...patch }, t);

          if (latest.feeRef) {
            t.set(
              userRef.collection("Transactions").doc(latest.feeRef),
              { status: "SUCCESSFUL", updatedAt: admin.firestore.FieldValue.serverTimestamp() },
              { merge: true },
            );
            await writeUpperLevelTransaction(latest.feeRef, { uid, userId: uid, status: "SUCCESSFUL" }, t);
          }
        } else if (isFailed) {
          const refundNaira = Number(latest.totalDebit || (Number(latest.amount || 0) + Number(latest.fee || 0)));
          transitionOutcome = { type: "failed", amount: refundNaira };
          const refundKobo = toKobo(refundNaira);
          t.update(userRef, {
            walletBalance: admin.firestore.FieldValue.increment(refundNaira),
            walletBalanceKobo: admin.firestore.FieldValue.increment(refundKobo),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          const failPatch = {
            status: "FAILED",
            failureReason: flwTransfer.complete_message || "Transfer was declined by destination bank.",
            flwData: flwTransfer,
            refunded: true,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          };
          t.update(txDocRef, failPatch);
          t.set(db.collection("transfer_references").doc(reference), { status: "FAILED", flwData: flwTransfer }, { merge: true });
          await writeUpperLevelTransaction(reference, { ...latest, ...failPatch }, t);

          if (latest.feeRef) {
            t.set(
              userRef.collection("Transactions").doc(latest.feeRef),
              {
                status: "FAILED",
                failureReason: "Parent transfer failed; fee refunded",
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            await writeUpperLevelTransaction(latest.feeRef, {
              uid,
              userId: uid,
              status: "FAILED",
              failureReason: "Parent transfer failed; fee refunded",
            }, t);
          }
        }
      });
    }

    if (transitionOutcome?.type === "success") {
      await notifyUserSafe({
        uid,
        title: "Transfer Successful",
        message: `Your bank transfer of ₦${Number(transitionOutcome.amount || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} is complete.`,
        type: "success",
        category: "transfer",
        details: `Ref: ${reference}`,
        link: `/Receipts/${reference}/${uid}`,
      });
    } else if (transitionOutcome?.type === "failed") {
      await notifyUserSafe({
        uid,
        title: "Transfer Failed & Refunded",
        message: `Your transfer could not be completed and ₦${Number(transitionOutcome.amount || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} has been refunded to your wallet.`,
        type: "alert",
        category: "transfer",
        details: `Ref: ${reference}`,
        link: "/wallet",
      });
    }

    return {
      status: flwStatus,
      message: flwTransfer.complete_message || `Transfer status: ${flwStatus}`,
      flwTransfer,
    };
  } catch (err) {
    logger.error(`Error querying Flutterwave status for ${reference}:`, err);
    return {
      status: txData.status || "PENDING",
      message: err.message,
    };
  }
});

export const retryCreateWallet = onCall({ cors: true }, async (req) => {
  const uid = req.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required to retry wallet creation.");
  }
  const userDoc = await db.collection("users").doc(uid).get();
  if (!userDoc.exists) {
    throw new HttpsError("not-found", "User profile not found.");
  }
  const userData = userDoc.data();
  if (userData.accountReference && userData.accountNumber) {
    await db.collection("failedWallets").doc(uid).delete().catch(() => { });
    return {
      status: "success",
      message: "Wallet is already fully active",
      accountReference: userData.accountReference,
      accountNumber: userData.accountNumber,
      barter_id: userData.barter_id,
    };
  }

  const { email, phonenumber, phoneNumber, firstName, lastName, country = "NG" } = userData;
  const phone = phonenumber || phoneNumber || "";
  const walletResult = await createWallet(email, phone, firstName, lastName, country, uid);

  if (walletResult && walletResult.status === "success") {
    const virtualResult = await createVirtualAccount(walletResult.accountReference, uid);
    if (virtualResult && virtualResult.status === "success") {
      await db.collection("failedWallets").doc(uid).delete().catch(() => { });
      return {
        status: "success",
        message: "Wallet and Virtual Account successfully configured!",
        accountReference: walletResult.accountReference,
      };
    }
    return {
      status: "partial_success",
      message: "Wallet created but virtual account pending",
      accountReference: walletResult.accountReference,
    };
  }

  throw new HttpsError("internal", walletResult?.message || "Failed to create wallet on retry");
});

// =========================================================================
// BANK CACHE & FETCHING
// =========================================================================
export const fetchBanks = onCall(async (req, context) => {
  const uid = req.auth?.uid;
  if (!uid) return { status: "error", message: "Unauthorized request" };

  try {
    // Check system_cache/banks_ng first
    const cacheDoc = await db.collection("system_cache").doc("banks_ng").get();
    if (cacheDoc.exists) {
      const cacheData = cacheDoc.data();
      const updatedAt = cacheData.updatedAt ? cacheData.updatedAt.toDate() : null;
      const ageHours = updatedAt ? (Date.now() - updatedAt.getTime()) / (1000 * 60 * 60) : 999;
      if (ageHours < 24 && Array.isArray(cacheData.banks) && cacheData.banks.length > 0) {
        return {
          status: "success",
          message: "Banks fetched successfully (cached)",
          bankDetails: cacheData.banks,
        };
      }
    }

    // Fallback: Fetch directly from Flutterwave and update cache
    logger.info("Fetching banks from Flutterwave API...");
    const url = "https://api.flutterwave.com/v3/banks/NG?include_provider_type=1";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const response = await res.json();
    if (response?.status === "success" && Array.isArray(response.data)) {
      await db.collection("system_cache").doc("banks_ng").set({
        banks: response.data,
        count: response.data.length,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updated_at: new Date().toISOString(),
      });
      return {
        status: "success",
        message: "Banks fetched successfully",
        bankDetails: response.data,
      };
    }
    return { status: "error", message: response?.message || "Failed to fetch banks" };
  } catch (error) {
    if (error.name === "AbortError") {
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error fetching Banks Info:", error);
    return { status: "error", message: error.message };
  }
});

export const refreshNigerianBanksCache = onSchedule(
  {
    schedule: "0 0 * * *", // Midnight Africa/Lagos
    timeZone: "Africa/Lagos",
  },
  async () => {
    logger.info("⏰ Running scheduled nightly refresh of Nigerian banks cache...");
    try {
      const flwSecKey = FLW_SECRET_KEY.value();
      const res = await fetch("https://api.flutterwave.com/v3/banks/NG?include_provider_type=1", {
        headers: {
          Authorization: `Bearer ${flwSecKey}`,
          Accept: "application/json",
        },
      });
      const data = await res.json();
      if (data?.status === "success" && Array.isArray(data.data)) {
        await db.collection("system_cache").doc("banks_ng").set({
          banks: data.data,
          count: data.data.length,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          updated_at: new Date().toISOString(),
        });
        logger.info(`✅ Successfully cached ${data.data.length} Nigerian banks in system_cache/banks_ng.`);
      }
    } catch (err) {
      logger.error("❌ Failed to refresh Nigerian banks cache:", err);
    }
  }
);

export const nightlyPsaWalletReconciliation = onSchedule(
  {
    schedule: "0 0 * * *", // Midnight Africa/Lagos
    timeZone: "Africa/Lagos",
  },
  async () => {
    const dateKey = new Date().toISOString().split("T")[0];
    logger.info(`⏰ Starting Nightly PSA Wallet Reconciliation for ${dateKey}...`);
    try {
      const usersSnap = await db.collection("users").where("accountReference", "!=", "").get();
      const flwSec = FLW_SECRET_KEY.value();
      let reconciledCount = 0;
      let driftCount = 0;
      const driftLogs = [];

      for (const doc of usersSnap.docs) {
        const u = doc.data();
        const accountReference = u.accountReference;
        if (!accountReference) continue;

        try {
          const res = await fetch(
            `https://api.flutterwave.com/v3/payout-subaccounts/${accountReference}/balances?currency=NGN`,
            {
              headers: {
                Authorization: `Bearer ${flwSec}`,
                Accept: "application/json",
              },
            }
          );
          const body = await res.json();
          if (body.status === "success" && body.data) {
            const liveBal = Number(body.data.available_balance || 0);
            const liveKobo = toKobo(liveBal);
            const firestoreBal = Number(u.walletBalance || 0);

            if (Math.abs(liveBal - firestoreBal) > 0.01) {
              driftCount++;
              driftLogs.push({
                uid: doc.id,
                email: u.email || "",
                accountReference,
                firestoreBal,
                liveBal,
                diff: liveBal - firestoreBal,
              });
              // Auto-sync Firestore balance to live PSA balance
              await doc.ref.update({
                walletBalance: liveBal,
                walletBalanceKobo: liveKobo,
                lastReconciledAt: admin.firestore.FieldValue.serverTimestamp(),
              });
            }
            reconciledCount++;
          }
        } catch (subErr) {
          logger.warn(`Could not check PSA balance for user ${doc.id}:`, subErr.message);
        }
      }

      await db.collection("admin_reconciliation_logs").doc(dateKey).set({
        dateKey,
        totalChecked: reconciledCount,
        driftCount,
        drifts: driftLogs,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      logger.info(`✅ Nightly Reconciliation Completed. Checked: ${reconciledCount}, Drifts Resolved: ${driftCount}`);
    } catch (err) {
      logger.error("❌ Nightly PSA Reconciliation error:", err);
    }
  }
);

//confirm Account details before user make a transfer/withdrawal
export const confirmAccountDetails = onCall(async (req, context) => {
  const uid = req.auth.uid;
  const payload = req.data;
  if (!uid || !payload)
    return { status: "error", message: "Unauthorized request" };
  const { account_bank, account_number } = payload;
  if (!account_bank || !account_number)
    return { status: "error", message: "Missing some payloads" };
  logger.info(`confirming account details for user ${uid}`);
  try {
    const response = await fetch(
      "https://api.flutterwave.com/v3/accounts/resolve",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          account_number,
          account_bank,
        }),
      },
    );

    const data = await response.json();

    if (data.status !== "success") {
      throw new Error(data.message || "Account resolution failed");
    }

    return data.data; // { account_number, account_name }
  } catch (err) {
    console.error("Account resolve error:", err);
    throw err;
  }
});

//end of wallet functions

export const paymentRedirect = onCall(async (req, context) => {
  const { email, phonenumber, name, amount, userID } = req.data;
  const payload = {
    tx_ref: `PayWaka-${userID}-${Date.now()}`,
    amount,
    currency: "NGN",
    redirect_url: "http://localhost:8080/paymentSuccesful",
    customer: {
      email,
      name,
      phonenumber,
    },
    customizations: {
      title: "Paywaka Payment Page",
    },
    configurations: {
      session_duration: 30, // Session timeout in minutes (maxValue: 1440)
      max_retry_attempt: 5, // Max retry (int)
    },
  };

  //API timeout Controller
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout

  //encryption(BVN, process.env.FLW_ENCRYPTION_KEY)

  try {
    const res = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    console.log("yeah this is from PaymentUI context: ", context.auth);
    logger.info("yeah this is from PaymentUI context: ", context.auth);
    return res.json();
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error initiating Payment:", error);
    return { status: "error", message: "Failed to initiate Payment" };
  }
});

//Verification of payment status before value is given to a user
export const verifyTransactionStatus = onCall(async (req, context) => {
  const payload = req.data;
  const expectedAmount = 50; //payload.amount;
  const tx_id = payload.tx_id;
  const url = `https://api.flutterwave.com/v3/transactions/${tx_id}/verify`;
  //API timeout Controller
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const data = await res.json();
    console.log("Transaction verification response:", data);
    if (
      data.status == "success" &&
      data.data.amount == expectedAmount &&
      data.data.currency == "NGN"
    ) {
      // return info to the clientside
      logger.info("Transaction verification successful:", data);
      return {
        status: "success",
        message: "Transaction verified successfully",
      };
    }
    console.log("verify", data.status, data.data.amount, data.data.currency);
    return logger.info(
      "Transaction verification unsuccessful as data mismatch:",
      data,
    );
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave Transaction verification API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error verifying transaction status:", error);
    return { status: "error", message: "Failed to verify transaction status" };
  }
});

//Fetching bills info
export const billsFetch = onCall(async (req, context) => {
  const payload = req.data;
  const billerCode = payload.billerCode;
  const url = `https://api.flutterwave.com/v3/billers/${billerCode}/items`;
  //API timeout Controller
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const data = await res.json();
    logger.info("successfully fetched bills info:", data);
    // return info to the clientside
    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave bills fetch API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error fetching bills:", error);
    return { status: "error", message: "Failed to fetch bills" };
  }
});

//payout Bill core function
const payoutBillCore = async (
  network,
  uid,
  billType,
  country,
  customer_id,
  amount,
  reference,
  billerCode,
  itemCode,
) => {
  if (
    !network ||
    !country ||
    !customer_id ||
    !amount ||
    !reference ||
    !billerCode ||
    !itemCode ||
    !billType
  )
    return logger.error("Missing required parameters for payoutBillCore");
  //const callback_url = `https://ca2554e253b1.ngrok-free.app/payoutsuccessfullmodule`;
  const url = `https://api.flutterwave.com/v3/billers/${billerCode}/items/${itemCode}/payment`;
  //API timeout Controller
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        country: country,
        customer_id: customer_id,
        amount: amount,
        reference: reference,
        //callback_url: callback_url,
      }),
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const data = await res.json();
    logger.info("topup dets", data.message);
    if (data.status == "success") {
      logger.info("successfully payed out bills:", data);
      //store Data to DB
      if (billType && data.data.amount) {
        await db
          .collection("users")
          .doc(uid)
          .collection("Transactions")
          .doc(data.data["tx_ref"])
          .set(
            {
              status: "successful",
              narration: billType,
              ...data.data,
            },
            { merge: true },
          );
        await db
          .collection("users")
          .doc(uid)
          .collection("bills")
          .doc(data.data["tx_ref"])
          .set(
            {
              billType,
              network: data.data.network,
              tx_ref: data.data["tx_ref"],
              amount: data.data.amoumt,
              customerId: data.data["phone_number"],
              status: "successful",
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
      }
      // return info to the clientside
      return { status: "successful", message: "successfully payed out bill" };
    } else {
      const tx_ref = reference;
      if (billType) {
        await db
          .collection("users")
          .doc(uid)
          .collection("Transactions")
          .doc(tx_ref)
          .set(
            {
              status: "failed",
              narration: billType,
              ...data.data,
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        await db
          .collection("users")
          .doc(uid)
          .collection("bills")
          .doc(tx_ref)
          .set(
            {
              billType,
              network,
              tx_ref,
              amount,
              customerId: customer_id,
              status: "failed",
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
      }
      logger.error("Error occured while paying bills:", data.message);
      // return info to the clientside
      return { status: "error", message: "Failed to pay bills" };
    }
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave bills payment API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error paying bills:", error);
    return { status: "error", message: "Failed to pay bills" };
  }
};

//validate the user's customer ID core Function
const validateCustomerCore = async (itemCode, customerID) => {
  const url = `https://api.flutterwave.com/v3/bill-items/${itemCode}/validate?customer=${customerID}`;
  //API timeout Controller
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const data = await res.json();
    if (data.status == "success") {
      logger.info("successfully validated customer Details:", data);
      return {
        status: "success",
        message: "Customer validated successfully",
        provider: data.data.name,
      };
    } else {
      logger.error("Customer validation failed:", data);
      return {
        status: "error",
        message: "Customer validation failed",
      };
    }
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave customerId verification API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error verifying customerId:", error);
    return {
      status: "error",
      message: "Failed to verify customerId",
    };
  }
};

// Validate Meter Number / Smartcard IUC (ClubKonnect Legacy V1 + legacy Flutterwave fallback)
export const validateCustomer = onCall({ cors: true }, async (req) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = req.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError(
      "unauthenticated",
      "Authentication required to validate customer details.",
    );
  }
  const payload = req.data || {};
  const billType = String(payload.billType || "").toLowerCase().trim();
  const provider = String(payload.provider || payload.company || payload.cableTV || "").trim();
  const meterType = String(payload.meterType || "01").trim();
  const customerId = String(payload.customerID || payload.meterNo || payload.smartCardNo || "").trim();

  if (!customerId) {
    return { status: "error", message: "Customer meter or smartcard number is required." };
  }

  try {
    const userId = getClubKonnectUserId();
    const apiKey = getClubKonnectApiKey();

    if (billType === "electricity" || payload.company || payload.meterNo) {
      const disco = normalizeClubKonnectDisco(provider);
      const typeParam = meterType === "02" ? "02" : "01";
      const url = `https://www.nellobytesystems.com/APIVerifyElectricityV1.asp?UserID=${encodeURIComponent(userId)}&APIKey=${encodeURIComponent(apiKey)}&ElectricCompany=${encodeURIComponent(disco.code)}&MeterNo=${encodeURIComponent(customerId)}&MeterType=${encodeURIComponent(typeParam)}`;
      const verifyRes = await fetchClubKonnectApi(url, 12000);
      const data = verifyRes.data || {};
      const customerName = String(data.customer_name || data.CustomerName || "").trim();
      if (
        verifyRes.success &&
        customerName &&
        !customerName.toUpperCase().includes("INVALID") &&
        !customerName.toUpperCase().includes("ERROR")
      ) {
        return {
          status: "success",
          message: "Meter number verified",
          customerName,
          provider: disco.label,
        };
      }
      return {
        status: "error",
        message: customerName || data.status || "Invalid meter number for selected electricity disco.",
      };
    }

    if (billType === "cable" || payload.cableTV || payload.smartCardNo) {
      const cableInfo = normalizeClubKonnectCableCode(provider);
      const url = `https://www.nellobytesystems.com/APIVerifyCableTVV1.asp?UserID=${encodeURIComponent(userId)}&APIKey=${encodeURIComponent(apiKey)}&CableTV=${encodeURIComponent(cableInfo.code)}&SmartCardNo=${encodeURIComponent(customerId)}`;
      const verifyRes = await fetchClubKonnectApi(url, 12000);
      const data = verifyRes.data || {};
      const customerName = String(data.customer_name || data.CustomerName || "").trim();
      if (
        verifyRes.success &&
        customerName &&
        !customerName.toUpperCase().includes("INVALID") &&
        !customerName.toUpperCase().includes("ERROR")
      ) {
        return {
          status: "success",
          message: "Smartcard / IUC verified",
          customerName,
          provider: cableInfo.label,
        };
      }
      return {
        status: "error",
        message: customerName || data.status || "Invalid smartcard / IUC number for selected provider.",
      };
    }

    const { itemCode } = payload;
    if (!itemCode) {
      return { status: "error", message: "Provider or itemCode is required for customer validation." };
    }
    const res = await validateCustomerCore(itemCode, customerId);
    if (res.status === "success") {
      return {
        status: "success",
        message: "customerID successfully verified",
        customerName: res.provider,
        provider: res.provider,
      };
    }
    return { status: "error", message: "Customer validation failed" };
  } catch (error) {
    logger.error("Error validating customer:", error.message);
    return { status: "error", message: "Failed to validate customer" };
  }
});

//Fetching paying out bill to customer
export const payoutBill = onCall(async (req, context) => {
  const payload = req.data;
  const country = payload.country;
  const network = payload.network;
  const uid = payload.uid;
  const customer_id = payload.customerID;
  const amount = payload.amount;
  const billType = payload.billType;
  //const userID = payload.userID
  //same as the refernce that was used to pay for the bill on the payment page but now has an extra _(1) at the end
  const reference = `${payload.reference}-one`;
  const billerCode = payload.billerCode;
  const itemCode = payload.itemCode;

  try {
    await payoutBillCore(
      network,
      uid,
      billType,
      country,
      customer_id,
      amount,
      reference,
      billerCode,
      itemCode,
    );
  } catch (error) {
    logger.error("Error paying out bill:", error);
  }
});

//Fetching paying out bill to customer
export const verifyBillPaymentStatus = onCall(async (req, context) => {
  const payload = req.data;
  const reference = payload.rawTx_Ref;
  //same as the refernce that was used to pay for the bill on the payment page but now has an extra _(1) at the end
  //const tx_ref = payload.ref
  const url = `https://api.flutterwave.com/v3/bills/PayWaka-EBOpxIuxxwUkdCi1cBtkKDzq7cV2-1754159103042?verbose=1`;
  //API timeout Controller
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const data = await res.json();
    logger.info(
      "successfully fetched bill payment status:",
      data,
      "payload: " + reference,
    );
    // return info to the clientside
    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave bills verification payment status API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error verifying bills payment status:", error);
    return {
      status: "error",
      message: "Failed to verify bills payment status",
    };
  }
});

//Bills History
export const billHistory = onCall(async (req, context) => {
  const payload = req.data;
  const { from, to, status, category, pageStart } = payload;
  //same as the refernce that was used to pay for the bill on the payment page but now has an extra _(1) at the end
  //const tx_ref = payload.ref
  const url = `https://api.flutterwave.com/v3/bills/history?status=${status}&from=${from}&to=${to}&page=${pageStart}&limit=10&category=${category}`;
  //API timeout Controller
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 5000); // 5 seconds timeout
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY.value()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal, // Attached the abort signal
    });
    clearTimeout(timeout); // Clear the timeout if the request completes in time
    const data = await res.json();
    if (data.status == "success") {
      logger.info("successfully fetched bills history");
      return {
        status: "success",
        message: "successfully fetched bills history",
        data: data.data,
        totalPages: data.meta["page_info"]["total_pages"],
        currentPages: data.meta["page_info"]["current_page"],
      };
    }
    logger.error("error occured", data);
  } catch (error) {
    if (error.name === "AbortError") {
      logger.error(
        "🔥 Timeout: Flutterwave bills Transactions History API took too long to respond: ",
        error,
      );
      return { status: "error", message: "Request timed out" };
    }
    logger.error("Error fetching bills history:", error);
    return {
      status: "error",
      message: "Failed to fetch bills transactions history",
    };
  }
});

// export const generateReceipt = functions.https.onCall(async (req, context) => {
//   const { id, uid, type } = req.data; // 👈 default to pdf
//   if (!id || !uid) {
//     throw new functions.https.HttpsError(
//       "invalid-argument",
//       "Missing ID or UID",
//     );
//   }

//   const url = `https://8e1eedb2e578.ngrok-free.app/Receipts/${id}/${uid}`;
//   let browser;

//   try {
//     const isLocal =
//       process.env.FUNCTIONS_EMULATOR === "true" ||
//       process.env.NODE_ENV !== "production";

//     if (isLocal) {
//       const puppeteerLocal = await import("puppeteer");
//       browser = await puppeteerLocal.launch({
//         headless: true,
//         args: ["--no-sandbox", "--disable-setuid-sandbox"],
//       });
//     } else {
//       browser = await puppeteer.launch({
//         args: chromium.args,
//         executablePath: await chromium.executablePath,
//         headless: chromium.headless,
//       });
//     }

//     const page = await browser.newPage();
//     await page.setUserAgent("PuppeteerBot/1.0");

//     // Load page
//     await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });

//     // Wait until spinner (if exists) is hidden
//     try {
//       await page.waitForSelector(".spinner", { hidden: true, timeout: 60000 });
//     } catch {
//       console.log("No spinner detected or already hidden.");
//     }

//     // Wait for receipt container
//     await page.waitForSelector(".receipt", { visible: true, timeout: 60000 });
//     const receiptElement = await page.$(".receipt");
//     if (!receiptElement) {
//       throw new Error("Receipt container not found or not visible.");
//     }

//     // Get bounding box (works for both modes)
//     const boundingBox = await receiptElement.boundingBox();
//     if (!boundingBox) {
//       throw new Error("Failed to get receipt bounding box.");
//     }

//     let fileBase64;

//     if (type === "image") {
//       // Boost resolution before screenshot
//       await page.setViewport({
//         width: 1200,
//         height: 800,
//         deviceScaleFactor: 2, // try 3 for even sharper
//       });

//       const boundingBox = await receiptElement.boundingBox();
//       if (!boundingBox) {
//         throw new Error("Failed to get receipt bounding box.");
//       }

//       const pngBuffer = await page.screenshot({
//         type: "png",
//         omitBackground: false,
//         clip: {
//           x: boundingBox.x,
//           y: boundingBox.y,
//           width: Math.min(boundingBox.width, page.viewport().width),
//           height: Math.min(boundingBox.height, page.viewport().height),
//         },
//       });

//       fileBase64 = pngBuffer.toString("base64");
//     } else {
//       // Cropped PDF matching receipt size
//       const pdfBuffer = await page.pdf({
//         printBackground: true,
//         width: `${boundingBox.width}px`,
//         height: `${boundingBox.height}px`,
//         pageRanges: "1",
//       });

//       fileBase64 = Buffer.from(pdfBuffer).toString("base64");
//     }

//     await browser.close();
//     return { success: true, id, type, file: fileBase64 };
//   } catch (err) {
//     if (browser) await browser.close();
//     console.error("Error generating receipt:", err);
//     throw new functions.https.HttpsError(
//       "internal",
//       err.message || "Puppeteer error",
//     );
//   }
// });

//Ref Logic
const generateRandomCode = () => {
  let length = 6;
  let char = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let res = "";
  for (let i = 0; i < length; i++) {
    res += char.charAt(Math.floor(Math.random() * char.length));
  }
  return `PWK-${res}`;
};

const getUniqueCode = async () => {
  let attempts = 0;
  // try a few times to avoid collisions
  while (attempts < 5) {
    const code = generateRandomCode();
    // query users collection to see if code already exists
    const q = await db
      .collection("users")
      .where("referralCode", "==", code)
      .limit(1)
      .get();
    if (q.empty) return code; // unique — return it
    attempts++;
  }
  // fallback: if collisions happen (very unlikely), include timestamp to guarantee uniqueness
  return +Date.now().toString(36);
};

export const handleNewRefferal = onDocumentCreated(
  {
    document: "users/{userId}",
    timeoutSeconds: 300,
    memory: "512MiB",
    retry: true,
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot || typeof snapshot.data !== "function") {
      logger.info("No data associated with the event");
      return null;
    }
    const userData = snapshot.data();
    if (!userData) {
      logger.info("Empty user document snapshot, skipping.");
      return null;
    }
    logger.info("New user signup detected, processing referral...", snapshot);

    const uid = event.params.userId;

    // Enforce anti-duplicate canonical email & alias lock before provisioning wallet or referrals
    let authUserRecord = null;
    try {
      authUserRecord = await admin.auth().getUser(uid);
    } catch (authLookupErr) {
      logger.warn(`[SignupGuard] Could not fetch Auth user ${uid}:`, authLookupErr?.message || authLookupErr);
    }

    const rawSignupEmail = String(
      userData.userEmail || userData.email || authUserRecord?.email || "",
    ).trim();

    if (!rawSignupEmail) {
      logger.warn(`[SignupGuard] Blocking profile creation without email for UID ${uid}`);
      await db.collection("users").doc(uid).delete().catch(() => { });
      return null;
    }

    const emailCheck = validateAndCanonicalizeEmail(rawSignupEmail);
    if (!emailCheck.valid) {
      logger.warn(`[SignupGuard] Rejected disallowed email (${emailCheck.code}) for UID ${uid}`);
      await Promise.allSettled([
        db.collection("admin_audit_logs").add({
          action: "SIGNUP_EMAIL_POLICY_BLOCKED",
          uid,
          code: emailCheck.code,
          reason: emailCheck.message,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }),
        db.collection("users").doc(uid).collection("preferences").doc(uid).delete(),
        db.collection("users").doc(uid).collection("achievements").doc("stats").delete(),
        db.collection("users").doc(uid).delete(),
        admin.auth().deleteUser(uid),
      ]);
      return null;
    }

    const canonicalHash = computeCanonicalEmailHash(emailCheck.canonicalEmail);
    try {
      // Check legacy users documents for existing canonical or exact match first
      const [legacyCanonSnap, legacyEmailSnap, legacyUserEmailSnap] = await Promise.all([
        db.collection("users").where("canonicalEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
        db.collection("users").where("email", "==", emailCheck.canonicalEmail).limit(2).get(),
        db.collection("users").where("userEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
      ]);

      const conflictingDoc = [
        ...legacyCanonSnap.docs,
        ...legacyEmailSnap.docs,
        ...legacyUserEmailSnap.docs,
      ].find((d) => d.id !== uid);

      if (conflictingDoc) {
        throw new Error(`DUPLICATE_LEGACY_USER:${conflictingDoc.id}`);
      }

      const uniqueEmailRef = db.collection("unique_emails").doc(canonicalHash);
      await db.runTransaction(async (tx) => {
        const lockSnap = await tx.get(uniqueEmailRef);
        if (lockSnap.exists && lockSnap.data()?.uid && lockSnap.data().uid !== uid) {
          throw new Error(`DUPLICATE_CANONICAL_LOCK:${lockSnap.data().uid}`);
        }
        tx.set(
          uniqueEmailRef,
          {
            uid,
            canonicalEmail: emailCheck.canonicalEmail,
            rawEmail: emailCheck.normalizedEmail,
            domain: emailCheck.canonicalDomain,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        tx.set(
          db.collection("users").doc(uid),
          {
            userEmail: emailCheck.normalizedEmail,
            canonicalEmail: emailCheck.canonicalEmail,
            canonicalEmailHash: canonicalHash,
          },
          { merge: true },
        );
      });
    } catch (dupErr) {
      logger.warn(`[SignupGuard] Duplicate account blocked for UID ${uid}:`, dupErr?.message || dupErr);
      await Promise.allSettled([
        db.collection("admin_audit_logs").add({
          action: "DUPLICATE_CANONICAL_SIGNUP_BLOCKED",
          uid,
          canonicalEmailHash: canonicalHash,
          reason: dupErr?.message || String(dupErr),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }),
        db.collection("users").doc(uid).collection("preferences").doc(uid).delete(),
        db.collection("users").doc(uid).collection("achievements").doc("stats").delete(),
        db.collection("users").doc(uid).delete(),
        admin.auth().deleteUser(uid),
      ]);
      return null;
    }

    //Create User Preferences
    const userPreferences = await db
      .collection("users")
      .doc(uid)
      .collection("preferences")
      .doc(uid)
      .set(
        {
          email: true,
          push: true,
          sms: false,
          marketing: true,
          surveys: true,
          rewards: true,
          loginAlerts: false,
          sessionTimeout: null,
        },
        { merge: true },
      );
    const twoFactor = db
      .collection("users")
      .doc(uid)
      .set({ twoFactor: false }, { merge: true });
    const shouldSkipWalletProvision =
      userData.skipTriggerWalletProvision === true ||
      Boolean(userData.accountReference) ||
      Boolean(userData.accountNumber);

    const rawFallbackName = String(
      userData.userName || authUserRecord?.displayName || emailCheck.normalizedEmail.split("@")[0] || "PayWaka User",
    ).trim();
    const fallbackNameParts = rawFallbackName.split(/\s+/).filter(Boolean);
    const resolvedFirstName = String(userData.firstName || fallbackNameParts[0] || "PayWaka").trim();
    const resolvedLastName = String(
      userData.lastName || fallbackNameParts.slice(1).join(" ") || "Member",
    ).trim();
    const resolvedPhone = String(
      userData.userPhone || userData.phonenumber || userData.phoneNumber || authUserRecord?.phoneNumber || "08000000000",
    ).trim();

    if (!userData.firstName || !userData.lastName) {
      await db
        .collection("users")
        .doc(uid)
        .set(
          {
            firstName: resolvedFirstName,
            lastName: resolvedLastName,
            userName: userData.userName || rawFallbackName,
            ...(userData.userPhone ? {} : { userPhone: authUserRecord?.phoneNumber || "" }),
          },
          { merge: true },
        )
        .catch(() => { });
    }

    const walletCreate = shouldSkipWalletProvision
      ? {
        status: "skipped",
        accountReference: userData.accountReference || null,
        accountNumber: userData.accountNumber || null,
      }
      : await createWallet(
        userData.userEmail || emailCheck.normalizedEmail,
        resolvedPhone,
        resolvedFirstName,
        resolvedLastName,
        "NG",
        uid,
      );
    if (walletCreate && walletCreate.status === "success") {
      logger.info("virtual Wallet args:", walletCreate);
      if (walletCreate.accountNumber) {
        logger.info(`🎉 Virtual account already resolved with NUBAN ${walletCreate.accountNumber} for user ${uid}`);
      } else {
        const virtualAccount = await createVirtualAccount(
          walletCreate?.accountReference,
          uid,
        );
        if (virtualAccount && virtualAccount.status === "success") {
          logger.info("Virtual account created successfully for user:", uid);
        } else {
          logger.error(
            "Error creating virtual account for user:",
            virtualAccount?.message,
            "and" + virtualAccount?.error,
          );
        }
      }
    }
    if (walletCreate && walletCreate.status === "error") {
      logger.error("Error creating wallet for user:", walletCreate.message);
    }
    logger.info("New user created:", uid, userData);

    //if the user has no referralCode assign one to them
    if (!userData.referralCode) {
      const newCode = await getUniqueCode();
      await db.collection("users").doc(uid).update({ referralCode: newCode });
    }

    //if the new user signed up with a referral code get the snapshot of the user that referred
    const referredByCode = userData.referredBy || null;
    if (!referredByCode) {
      await db.collection("users").doc(uid).update({ referralHandled: true });
      await notifyUserSafe({
        uid,
        title: "Welcome to PayWaka!",
        message: "Your PayWaka account is ready. Fund your wallet to pay bills and earn rewards.",
        type: "info",
        category: "system",
        link: "/dashboard",
      });
      return null;
    }

    const referrerSnapShot = await db
      .collection("users")
      .where("referralCode", "==", referredByCode)
      .limit(1)
      .get();

    if (referrerSnapShot.empty) {
      await db.collection("users").doc(uid).update({
        referralHandled: true,
        referredByInvalid: true,
        referredBy: referredByCode, // keep original used code for auditing
      });
      await notifyUserSafe({
        uid,
        title: "Welcome to PayWaka!",
        message: "Your PayWaka account is ready. Fund your wallet to pay bills and earn rewards.",
        type: "info",
        category: "system",
        link: "/dashboard",
      });
      return null;
    }

    //if the referrerSnapShot is not empty extract the uid of the referrer from the snapshot
    const referrerDoc = referrerSnapShot.docs[0];
    const referrerId = referrerDoc.id;

    //avoid users referring themselves
    if (referrerId === uid) {
      await db.collection("users").doc(uid).update({
        referralHandled: true,
        selfReferralBlocked: true,
      });
      return null;
    }

    //check if the new user has been referred in the past (standardized lowercase collection).
    const existingReferral = await db
      .collection("referrals")
      .where("referredId", "==", uid)
      .limit(1)
      .get();
    if (!existingReferral.empty) {
      await db.collection("users").doc(uid).update({
        referralHandled: true,
        duplicateReferralIgnored: true,
      });
      return null;
    }

    // 4) Record pending referral atomically with deterministic doc IDs (20 pts awarded on first ₦1,000+ funded bill)
    try {
      let alreadyRecorded = false;
      await db.runTransaction(async (tx) => {
        const newUserLastLogRef = db
          .collection("users")
          .doc(uid)
          .collection("lastLogin")
          .doc("details01");
        const referrerDocRef = db.collection("users").doc(referrerId);
        const referrerRefDocs = db
          .collection("users")
          .doc(referrerId)
          .collection("referrals")
          .doc(uid);
        const referralRef = db.collection("referrals").doc(uid);

        const [referrerSnap, existingRefSnap] = await Promise.all([
          tx.get(referrerDocRef),
          tx.get(referralRef),
        ]);
        if (!referrerSnap.exists) {
          throw new Error("The referrer does not exists");
        }
        if (existingRefSnap.exists) {
          alreadyRecorded = true;
          return;
        }

        tx.set(referralRef, {
          referrerId,
          referredId: uid,
          status: "pending_first_bill",
          points: 0,
          targetPoints: REFERRAL_REWARD_POINTS,
          minBillAmountNaira: REFERRAL_MIN_BILL_AMOUNT_NAIRA,
          rewardType: "points",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        tx.set(
          newUserLastLogRef,
          {
            refferredBy: referrerId,
          },
          { merge: true },
        );

        tx.set(
          referrerRefDocs,
          {
            name: userData.userName || userData.firstName || "PayWaka Member",
            status: "pending_first_bill",
            points: 0,
            targetPoints: REFERRAL_REWARD_POINTS,
            email: userData.userEmail || userData.email || "",
            referredOn: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );

        const newUserRef = db.collection("users").doc(uid);
        tx.update(newUserRef, {
          referredByUid: referrerId,
          referralHandled: true,
        });
      });

      if (!alreadyRecorded) {
        const invitedDisplay = userData.userName || userData.firstName || "A friend";
        await Promise.allSettled([
          notifyUserSafe({
            uid: referrerId,
            title: "Referral Joined!",
            message: `${invitedDisplay} joined with your link. You'll earn +${REFERRAL_REWARD_POINTS} PayWaka points once they pay a bill of ₦${REFERRAL_MIN_BILL_AMOUNT_NAIRA.toLocaleString("en-NG")}+.`,
            type: "info",
            category: "referral",
            link: "/referrals",
          }),
          notifyUserSafe({
            uid,
            title: "Welcome to PayWaka!",
            message: "Your account is ready. Fund your wallet to pay bills and earn rewards.",
            type: "info",
            category: "system",
            link: "/dashboard",
          }),
        ]);
      }
    } catch (err) {
      // transaction failed — log and mark the user doc so you can debug
      console.error("referral transaction failed:", err);
      await db
        .collection("users")
        .doc(uid)
        .update({
          referralHandled: false,
          referralError: err.message || String(err),
        });
      return null;
    }
    //done
    return null;
  },
);

export const processAirtimeTopupRequest = onDocumentCreated(
  "airtimeTopupRequests/{reqId}",
  async (event) => {
    // request data
    const snapshot = event.data;
    const req = snapshot.data();
    if (!req) {
      logger.error("No data associated with the event");
      return null;
    }
    const reqRef = event.params.reqId;

    // Retire legacy referral ₦100 airtime payouts: referrals earn strictly 20 PayWaka points.
    if (req.referraldocId) {
      await db.collection("airtimeTopupRequests").doc(reqRef).update({
        status: "retired_points_only",
        retiredAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      logger.info(`Retired referral airtime top-up request ${reqRef} (points-only policy).`);
      return null;
    }

    logger.info("Processing new data top-up request...", req);

    // simple validation: you need a phone to top-up
    if (!req.userPhone) {
      // update request and referral to failed so you can fix caller data later
      await db.collection("airtimeTopupRequests").doc(reqRef).update({
        status: "failed",
        failureReason: "referrer_missing_phone",
      });
      //updates the referrals record on the error
      if (req.referraldocId) {
        await db.collection("referrals").doc(req.referraldocId).update({
          status: "failed",
          failureReason: "referrer_missing_phone",
        });
      }
      return null;
    }

    try {
      //validate the referrer's network provider
      const validate = await validateCustomerCore("AT099", req.userPhone);
      let network;
      let billerCode;
      let itemCode;
      const country = "NG";
      const reference = req.idempotencyKey;
      const customer_id = req.userPhone;
      const amount = 100; //₦100 airtime

      if (validate.status !== "success") {
        // await reqRef.update({});
        logger.error(`Customer validation failed ${req.userPhone}:`, validate);
        return null;
      } else if (validate.status === "success") {
        network = validate.provider;
        switch (network) {
          case "MTN":
            billerCode = "BIL099";
            itemCode = "AT099";
            break;
          case "AIRTEL":
            billerCode = "BIL100";
            itemCode = "AT100";
            break;
          case "GLO":
            billerCode = "BIL102";
            itemCode = "AT102";
            break;
          default: //9mobile
            billerCode = "BIL103";
            itemCode = "AT103";
            break;
        }
      }
      //end of validation of the referrer's network provider
      logger.info(
        "billerCode, itemCode, network:",
        "billler: " + billerCode,
        "itemCode: " + itemCode,
        "network: " + network,
      );

      const resp = await payoutBillCore(
        network,
        req.referrerId,
        "airtime",
        country,
        customer_id,
        amount,
        reference,
        billerCode,
        itemCode,
      );

      // if success, update request + referral status, write reward entry
      logger.info("Top-up response:", resp.message);
      if (resp.data && resp.status === "success") {
        // mark top-up request success
        await db
          .collection("airtimeTopupRequests")
          .doc(reqRef)
          .update({
            status: "success",
            providerReference: resp.data.reference || null,
            completedAt: admin.firestore.FieldValue.serverTimestamp(),
          });

        // mark referral as rewarded
        if (req.referraldocId) {
          //updates the referrals record on the successful reward implementation
          await db.collection("referrals").doc(req.referraldocId).update({
            status: "rewarded",
            rewardedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }

        // write a rewards entry inside referrer's subcollection for history/UX
        await db
          .collection("users")
          .doc(req.referrerId)
          .collection("rewards")
          .add({
            type: "Airtime",
            amount: "₦100",
            referraldocId: req.referraldocId || null, //link to the referrals record
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            providerReference: resp.data.reference || null,
          });
      } else {
        //later try to add a bill pay retry here
        // vendor returned but indicated failure — persist the full response for debugging
        logger.error("Top-up failed:", resp.message);
        await db
          .collection("airtimeTopupRequests")
          .doc(reqRef)
          .update({
            status: "failed",
            failureReason: JSON.stringify(resp.data || "vendor_failed"),
            completedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        if (req.referraldocId) {
          //updates the referrals record on the error
          await db.collection("referrals").doc(req.referraldocId).update({
            status: "failed",
            failureReason: "vendor_rejected",
          });
        }
      }
    } catch (err) {
      // network or other error — log and persist failure reason
      console.error("Top-up API error:", err.message || err);
      await db
        .collection("airtimeTopupRequests")
        .doc(reqRef)
        .update({
          status: "failed",
          failureReason: err.message || String(err),
        });
      if (req.referraldocId) {
        //updates the referrals record on the error
        await db
          .collection("referrals")
          .doc(req.referraldocId)
          .update({
            status: "failed",
            failureReason: err.message || String(err),
          });
      }
    }
    return null;
  },
);

/**
 * Pure deterministic streak & check-in reward calculator.
 * - Daily check-in reward: 3 points
 * - Streak persists across month boundaries (never resets on the 1st of the month)
 * - 20-day streak milestone: 200 points awarded strictly ONCE EVER per user
 */
export function computeCheckinOutcome({
  userData = {},
  alreadyCheckedInToday = false,
  hadLegacyYesterday = false,
  milestoneDocExists = false,
  dateKey,
  yesterdayKey,
}) {
  if (alreadyCheckedInToday) {
    return { alreadyCheckedIn: true };
  }
  const prevStreak = Math.max(0, Number(userData.streak || 0));
  const isConsecutive =
    userData.lastCheckinDate === yesterdayKey ||
    (!userData.lastCheckinDate && prevStreak > 0 && hadLegacyYesterday);
  const nextStreak = isConsecutive ? prevStreak + 1 : 1;

  const alreadyAwardedMilestone =
    Boolean(userData.streak20MilestoneAwarded) || Boolean(milestoneDocExists);
  const milestoneBonus =
    nextStreak >= 20 && !alreadyAwardedMilestone ? STREAK_20_MILESTONE_POINTS : 0;
  const dailyPoints = DAILY_CHECKIN_POINTS;
  const totalPointsAwarded = dailyPoints + milestoneBonus;

  return {
    alreadyCheckedIn: false,
    dateKey,
    nextStreak,
    longestStreak: Math.max(Number(userData.longestStreak || 0), nextStreak),
    dailyPoints,
    milestoneBonus,
    totalPointsAwarded,
    milestoneUnlockedNow: milestoneBonus > 0,
  };
}

/**
 * Awards strictly 20 PayWaka points to the referrer once the referred user
 * completes their first wallet-funded bill of >= ₦1,000.
 * Uses deterministic doc IDs (referrals/{referredUid} and points/referral_{referredUid})
 * inside a Firestore transaction so concurrent callbacks/retries cannot double-credit.
 */
export async function awardQualifiedReferralBonusCore({
  referredUid,
  requestId,
  faceAmountNaira,
  walletContributionNaira,
  dbOverride = db,
  notifyFn = notifyUserSafe,
}) {
  const faceAmt = Number(faceAmountNaira || 0);
  const walletAmt = Number(walletContributionNaira || 0);
  if (
    !referredUid ||
    !requestId ||
    faceAmt < REFERRAL_MIN_BILL_AMOUNT_NAIRA ||
    walletAmt <= 0
  ) {
    return { rewarded: false, reason: "threshold_not_met" };
  }

  const referralRef = dbOverride.collection("referrals").doc(referredUid);
  let awardedReferrerId = null;

  const txResult = await dbOverride.runTransaction(async (tx) => {
    const refSnap = await tx.get(referralRef);
    if (!refSnap.exists) {
      return { rewarded: false, reason: "no_referral_record" };
    }
    const refData = refSnap.data() || {};
    if (refData.status === "rewarded") {
      return { rewarded: false, reason: "already_rewarded" };
    }
    const referrerId = String(refData.referrerId || "").trim();
    if (!referrerId || referrerId === referredUid) {
      return { rewarded: false, reason: "invalid_referrer" };
    }

    const referrerRef = dbOverride.collection("users").doc(referrerId);
    const referrerPtsRef = referrerRef.collection("points").doc(`referral_${referredUid}`);
    const referrerSubRef = referrerRef.collection("referrals").doc(referredUid);

    const [referrerSnap, referrerPtsSnap] = await Promise.all([
      tx.get(referrerRef),
      tx.get(referrerPtsRef),
    ]);
    if (!referrerSnap.exists || referrerPtsSnap.exists) {
      return { rewarded: false, reason: "already_credited_or_missing_referrer" };
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    tx.set(
      referralRef,
      {
        status: "rewarded",
        points: REFERRAL_REWARD_POINTS,
        qualifiedTxRef: requestId,
        qualifiedAmountNaira: faceAmt,
        rewardedAt: now,
        updatedAt: now,
      },
      { merge: true },
    );

    tx.create(referrerPtsRef, {
      type: "referrals",
      points: REFERRAL_REWARD_POINTS,
      direction: "credit",
      referredId: referredUid,
      qualifiedTxRef: requestId,
      createdAt: now,
    });

    tx.update(referrerRef, {
      refferalsCount: admin.firestore.FieldValue.increment(1),
      points: admin.firestore.FieldValue.increment(REFERRAL_REWARD_POINTS),
      lastReferralAt: now,
      updatedAt: now,
    });

    tx.set(
      referrerSubRef,
      {
        status: "rewarded",
        points: REFERRAL_REWARD_POINTS,
        qualifiedTxRef: requestId,
        rewardedAt: now,
      },
      { merge: true },
    );

    awardedReferrerId = referrerId;
    return { rewarded: true, referrerId, points: REFERRAL_REWARD_POINTS };
  });

  if (txResult.rewarded && awardedReferrerId && typeof notifyFn === "function") {
    await notifyFn({
      uid: awardedReferrerId,
      title: "Referral Bonus Earned!",
      message: `+${REFERRAL_REWARD_POINTS} PayWaka points credited! Your referred friend completed a ₦${faceAmt.toLocaleString("en-NG")} bill payment.`,
      type: "success",
      category: "referral",
      link: "/referrals",
    }).catch(() => { });
  }

  return txResult;
}

// Authoritative server-time daily check-in (immune to client clock tampering & race conditions)
export const checkin = onCall({ cors: true }, async (req) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = req.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError(
      "unauthenticated",
      "You must be logged in to perform this action.",
    );
  }

  // Strictly use authoritative Africa/Lagos server time (never trust client date/id)
  const { dateKey, yesterdayKey, year, month, day } = getLagosDateParts(new Date());
  const userRef = db.collection("users").doc(uid);
  const checkinRef = userRef.collection("points").doc(`checkin_${dateKey}`);
  const legacyTodayRef = userRef.collection("points").doc(dateKey);
  const legacyYesterdayRef = userRef.collection("points").doc(yesterdayKey);
  const milestoneRef = userRef.collection("points").doc("milestone_streak_20");

  const outcome = await db.runTransaction(async (tx) => {
    const [userSnap, checkinSnap, legacyTodaySnap, legacyYesterdaySnap, milestoneSnap] =
      await Promise.all([
        tx.get(userRef),
        tx.get(checkinRef),
        tx.get(legacyTodayRef),
        tx.get(legacyYesterdayRef),
        tx.get(milestoneRef),
      ]);

    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const calc = computeCheckinOutcome({
      userData,
      alreadyCheckedInToday: checkinSnap.exists || legacyTodaySnap.exists,
      hadLegacyYesterday: legacyYesterdaySnap.exists,
      milestoneDocExists: milestoneSnap.exists,
      dateKey,
      yesterdayKey,
    });

    if (calc.alreadyCheckedIn) {
      throw new HttpsError("already-exists", "Already checked in today");
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    tx.create(checkinRef, {
      type: "checkin",
      dateKey,
      year,
      month,
      day,
      points: calc.dailyPoints,
      direction: "credit",
      streak: calc.nextStreak,
      createdAt: now,
    });

    if (calc.milestoneUnlockedNow) {
      tx.create(milestoneRef, {
        type: "streak_milestone",
        milestoneDays: 20,
        points: calc.milestoneBonus,
        direction: "credit",
        dateKey,
        createdAt: now,
      });
    }

    const userUpdates = {
      streak: calc.nextStreak,
      lastCheckinDate: dateKey,
      longestStreak: calc.longestStreak,
      points: admin.firestore.FieldValue.increment(calc.totalPointsAwarded),
      updatedAt: now,
    };
    if (calc.milestoneUnlockedNow) {
      userUpdates.streak20MilestoneAwarded = true;
      userUpdates.streak20MilestoneAwardedAt = now;
    }
    tx.set(userRef, userUpdates, { merge: true });

    return calc;
  });

  logger.info(
    `✅ Daily check-in completed for ${uid}: date=${dateKey}, streak=${outcome.nextStreak}, pointsAwarded=${outcome.totalPointsAwarded}`,
  );
  return {
    status: "success",
    date: dateKey,
    year,
    month,
    day,
    streak: outcome.nextStreak,
    dailyPoints: outcome.dailyPoints,
    milestoneBonus: outcome.milestoneBonus,
    pointsAwarded: outcome.totalPointsAwarded,
  };
});

export const getServerTime = onCall({ cors: true }, async (req) => {
  const { dateKey, year, month, day } = getLagosDateParts(new Date());
  logger.info("getServerTime uid=" + (req.auth?.uid || "anonymous") + " date=" + dateKey);
  return {
    status: "success",
    serverDate: dateKey,
    year,
    month,
    day,
    timezone: "Africa/Lagos",
    serverEpochMs: Date.now(),
  };
});

export const userDPUpdate = onCall({ cors: true }, async (req) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = req.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const DP = typeof req.data?.DP === "string" ? req.data.DP.trim() : "";
  if (!DP) {
    throw new HttpsError("invalid-argument", "Valid DP URL is required.");
  }
  const userRef = db.collection("users").doc(uid);
  const userSnapshot = await userRef.get();
  try {
    if (userSnapshot.exists) {
      const referrerUid = userSnapshot.data()?.referredByUid;
      if (referrerUid) {
        await db
          .collection("users")
          .doc(referrerUid)
          .collection("referrals")
          .doc(uid)
          .set({ dp: DP }, { merge: true });
        return {
          status: "success",
          message: "Profile pic updated sucessfully",
        };
      }
    }
    logger.info("No referrer for this user");
    return { status: "success", message: "No referrer" };
  } catch (err) {
    logger.error("userDp failed to push into the referrer DB", err);
    return {
      status: "failed",
      message:
        "something occured while trying to update your Profile Pic please try again",
    };
  }
});

/// Login security alert trigger with FCM WebPush + branded Obsidian Emerald Resend email
export const loginNotification = beforeUserSignedIn(
  { secrets: [RESEND_API_KEY] },
  async (event) => {
    const user = event.data;
    if (!user?.email) return;

    const prefSnap = await db
      .collection("users")
      .doc(user.uid)
      .collection("preferences")
      .doc(user.uid)
      .get();

    if (!prefSnap.exists) {
      logger.info(`No preferences doc found for ${user.uid}, skipping login alert.`);
      return;
    }

    const { loginAlerts } = prefSnap.data() || {};
    if (!loginAlerts) {
      logger.info(`Login alerts disabled for ${user.uid}, skipping.`);
      return;
    }

    // 1. Send FCM push notification to all registered tokens (QuerySnapshot uses .empty)
    const tokensSnap = await db
      .collection("users")
      .doc(user.uid)
      .collection("fcmTokens")
      .get();

    if (!tokensSnap.empty) {
      const tokens = tokensSnap.docs
        .map((d) => d.data()?.token)
        .filter((t) => typeof t === "string" && t.length > 0);

      if (tokens.length > 0) {
        const pushTitle = "New Sign-In Detected";
        const pushBody = "A new sign-in was recorded on your PayWaka account.";
        const pushResp = await getMessaging().sendEachForMulticast({
          tokens,
          notification: {
            title: pushTitle,
            body: pushBody,
          },
          data: {
            link: "/settings",
            category: "security",
            type: "alert",
          },
          webpush: {
            headers: { Urgency: "high" },
            notification: {
              title: pushTitle,
              body: pushBody,
              icon: "/logo.png",
              badge: "/plogo.svg",
              tag: "paywaka-login-alert",
            },
            fcmOptions: {
              link: "/settings",
            },
          },
        });

        const cleanupOps = [];
        pushResp?.responses?.forEach((r, idx) => {
          if (
            !r.success &&
            (r.error?.code === "messaging/registration-token-not-registered" ||
              r.error?.code === "messaging/invalid-registration-token")
          ) {
            cleanupOps.push(tokensSnap.docs[idx]?.ref?.delete().catch(() => { }));
          }
        });
        if (cleanupOps.length > 0) {
          await Promise.allSettled(cleanupOps);
        }
      }
    }

    // 2. Send branded Resend security email
    const resend = getResendClient();
    if (!resend) {
      logger.warn("[LoginAlert] Resend client not configured, skipping email.");
      return;
    }

    const loginTime = new Date().toLocaleString("en-GB", {
      timeZone: "Africa/Lagos",
      dateStyle: "full",
      timeStyle: "short",
    });

    const signInMethod = event.credential?.signInMethod ?? "Email & Password";

    const { error } = await resend.emails.send({
      from: getResendFromAddress(),
      to: user.email,
      subject: "New sign-in to your PayWaka account",
      html: getLoginAlertEmailHtml({
        displayName: user.displayName,
        email: user.email,
        loginTime,
        signInMethod,
      }),
      attachments: [getPaywakaLogoAttachment()],
    });

    if (error) {
      logger.error("Resend failed to send login notification:", error);
    }
  },
);

export const onUserLogin = onDocumentUpdated(
  "users/{uid}/lastLogin/details01",
  async (event) => {
    logger.info("see login det: ", event.data.after);
    const uid = event.params.uid;
    const data = event.data.after.data();
    const referrerId = data?.refferredBy;
    if (!referrerId) {
      //logger.info("event: ", event.data)
      return logger.warn(`No referrerID found for uid ${uid}`);
    }
    const referrerRef = db
      .collection("users")
      .doc(referrerId)
      .collection("referrals")
      .doc(uid);
    await referrerRef.set({ lastLogin: data?.lastLogin }, { merge: true });
  },
);

// ==========================================
// LIVE BILLS PROVIDER INTEGRATION (CLUBKONNECT / NELLOBYTE)
// ==========================================

function sanitizeEnvCredential(raw) {
  return String(raw || "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
}

let _lastEnvReloadAt = 0;
function refreshLocalEnvIfNeeded() {
  const now = Date.now();
  if (now - _lastEnvReloadAt < 2000) return;
  _lastEnvReloadAt = now;
  try {
    // Allow key rotation in functions/.env to take effect immediately in local emulator
    dotenv.config({ path: "./.env", override: true });
  } catch (_) { }
}

function getClubKonnectUserId() {
  refreshLocalEnvIfNeeded();
  return sanitizeEnvCredential(process.env.CLUBKONNECT_USER_ID);
}

function getClubKonnectApiKey() {
  refreshLocalEnvIfNeeded();
  return sanitizeEnvCredential(process.env.CLUBKONNECT_API_KEY);
}

function getClubKonnectNetworkCode(networkName) {
  if (!networkName) return "01";
  const name = String(networkName).toLowerCase();
  if (name.includes("mtn")) return "01";
  if (name.includes("glo")) return "02";
  if (name.includes("9mob") || name.includes("etisalat") || name.includes("t2")) return "03";
  if (name.includes("airtel")) return "04";
  return "01";
}

const CLUBKONNECT_DISCO_MAP = {
  "01": { code: "01", label: "Eko Electric (EKEDC)" },
  "02": { code: "02", label: "Ikeja Electric (IKEDC)" },
  "03": { code: "03", label: "Abuja Electric (AEDC)" },
  "04": { code: "04", label: "Kano Electric (KEDCO)" },
  "05": { code: "05", label: "Port Harcourt Electric (PHEDC)" },
  "06": { code: "06", label: "Jos Electric (JEDC)" },
  "07": { code: "07", label: "Ibadan Electric (IBEDC)" },
  "08": { code: "08", label: "Kaduna Electric (KAEDCO)" },
  "09": { code: "09", label: "Enugu Electric (EEDC)" },
  "10": { code: "10", label: "Benin Electric (BEDC)" },
  "11": { code: "11", label: "Yola Electric (YEDC)" },
  "12": { code: "12", label: "Aba Electric (APLE)" },
};

export function normalizeClubKonnectDisco(input) {
  const raw = String(input || "").trim();
  const padded = /^\d+$/.test(raw) ? raw.padStart(2, "0") : "";
  if (padded && CLUBKONNECT_DISCO_MAP[padded]) {
    return CLUBKONNECT_DISCO_MAP[padded];
  }
  const lower = raw.toLowerCase();
  if (lower.includes("eko") || lower.includes("ekedc")) return CLUBKONNECT_DISCO_MAP["01"];
  if (lower.includes("ikeja") || lower.includes("ikedc")) return CLUBKONNECT_DISCO_MAP["02"];
  if (lower.includes("abuja") || lower.includes("aedc")) return CLUBKONNECT_DISCO_MAP["03"];
  if (lower.includes("kano") || lower.includes("kedc")) return CLUBKONNECT_DISCO_MAP["04"];
  if (lower.includes("port") || lower.includes("phed")) return CLUBKONNECT_DISCO_MAP["05"];
  if (lower.includes("jos") || lower.includes("jed")) return CLUBKONNECT_DISCO_MAP["06"];
  if (lower.includes("ibadan") || lower.includes("ibedc")) return CLUBKONNECT_DISCO_MAP["07"];
  if (lower.includes("kaduna") || lower.includes("kaed")) return CLUBKONNECT_DISCO_MAP["08"];
  if (lower.includes("enugu") || lower.includes("eedc")) return CLUBKONNECT_DISCO_MAP["09"];
  if (lower.includes("benin") || lower.includes("bedc")) return CLUBKONNECT_DISCO_MAP["10"];
  if (lower.includes("yola") || lower.includes("yedc")) return CLUBKONNECT_DISCO_MAP["11"];
  if (lower.includes("aba") || lower.includes("aple")) return CLUBKONNECT_DISCO_MAP["12"];
  return { code: padded || raw || "01", label: raw || "Electricity Disco" };
}

export function normalizeClubKonnectCableCode(input) {
  const raw = String(input || "").trim().toLowerCase();
  if (raw === "01" || raw.includes("dstv")) return { code: "dstv", label: "DStv", tvKey: "DStv" };
  if (raw === "02" || raw.includes("gotv")) return { code: "gotv", label: "GOtv", tvKey: "GOtv" };
  if (raw === "03" || raw.includes("startim")) return { code: "startimes", label: "StarTimes", tvKey: "Startimes" };
  if (raw === "04" || raw.includes("showmax")) return { code: "showmax", label: "Showmax", tvKey: "Showmax" };
  return { code: raw || "dstv", label: input || "Cable TV", tvKey: "DStv" };
}

// Official ClubKonnect APIParaGetDisputeResolutionV1 business status descriptions
const CLUBKONNECT_STATUS_DESCRIPTIONS = {
  "100": "Order has been received and is awaiting processing.",
  "199": "Unspecified error while receiving the order.",
  "200": "Transaction completed successfully.",
  "201": "Network Unresponsive — no response received after 60 seconds. ClubKonnect retries every 5 minutes for up to 1 hour before cancellation.",
  "299": "Unspecified error after completion stage.",
  "300": "Transaction was sent and is awaiting a response from the network operator.",
  "399": "Unspecified error while processing the order.",
  "400": "Provider authentication failed (INVALID_CREDENTIALS).",
  "401": "Invalid API request URL format (MISSING_CREDENTIALS).",
  "402": "Provider UserID field is empty.",
  "403": "Provider API key field is empty.",
  "404": "Mobile network parameter is empty.",
  "405": "Purchase amount parameter is empty.",
  "406": "Invalid purchase amount for this service.",
  "407": "Order amount is below the minimum (₦100).",
  "408": "Order amount is below the bulk minimum (₦50,000).",
  "409": "Invalid recipient phone number entered.",
  "410": "Provider API configuration error (INVALID_API_ERROR1).",
  "411": "Provider API configuration error (INVALID_API_ERROR2).",
  "412": "Provider reseller gateway balance insufficient (INSUFFICIENT_APIAMOUNT).",
  "413": "Invalid API configuration or API access not permitted.",
  "414": "Invalid payment option on provider gateway.",
  "415": "Insufficient API store dealer balance.",
  "416": "Insufficient API store balance.",
  "417": "Insufficient provider reseller balance.",
  "418": "Invalid mobile network code.",
  "499": "Unspecified provider order error.",
  "500": "Order cancelled by API user.",
  "501": "Order cancelled by provider server.",
  "506": "Order cancelled due to provider server busy.",
  "507": "Order cancelled due to network error.",
  "508": "Your request cannot be processed at this time.",
  "509": "Order cancelled and credited back due to failed transaction.",
  "510": "Transaction failed during processing and was cancelled.",
  "511": "Transaction cancelled after downstream provider failure.",
  "512": "Request is not valid and was cancelled.",
  "513": "Recharge failed and was cancelled.",
  "514": "Transaction rejected by downstream provider and cancelled.",
  "515": "Recipient account is in an ineligible state.",
  "516": "Recipient is not a valid subscriber for this service.",
  "517": "Recipient is not eligible for this offer.",
  "518": "Subscriber is not eligible for this data purchase.",
  "519": "Subscriber already has an existing plan pending activation.",
  "520": "Recipient is not a valid user on the specified network.",
  "521": "Order is already completed, cancelled, or refunded.",
  "599": "Unspecified provider cancellation error.",
  "600": "Transaction placed on hold due to network error.",
  "601": "Temporary processing limitation; order is on hold for retry.",
  "602": "Transaction failed and funds were credited back on provider.",
  "603": "Transaction failed during processing.",
  "604": "Transaction failure indicated by downstream provider.",
  "605": "Recharge attempt failed and placed on hold.",
  "606": "Transaction placed on hold by API user.",
  "699": "Unspecified on-hold error.",
  "799": "Unspecified error while processing the order.",
  "899": "Transaction failed and was refunded by provider.",
};

/**
 * Classifies a ClubKonnect JSON response strictly per APIParaGetDisputeResolutionV1.
 * Critical guard: statusCode 201 ("ORDER_COMPLETED" + "Network Unresponsive") and
 * Prepaid electricity responses missing a real non-placeholder metertoken are NOT terminal successes!
 */
export function classifyClubKonnectResponse(res, { category = "", meterType = "01" } = {}) {
  if (!res || typeof res !== "object") {
    return {
      outcome: "FAILED",
      isSuccess: false,
      isPending: false,
      isFailed: true,
      needsCancel: false,
      isProviderBalanceIssue: false,
      statusCode: "",
      status: "EMPTY_RESPONSE",
      remark: "",
      orderId: "",
      meterToken: "",
      reason: "Empty or malformed response from ClubKonnect.",
    };
  }

  const rawCode = String(res.statuscode ?? res.statusCode ?? res.StatusCode ?? "").trim();
  const rawStatus = String(res.status ?? res.orderstatus ?? res.OrderStatus ?? "").trim().toUpperCase();
  const rawRemark = String(res.remark ?? res.orderremark ?? res.OrderRemark ?? res.description ?? res.msg ?? "").trim();
  const remarkUpper = rawRemark.toUpperCase();
  const orderId = String(res.orderid ?? res.orderId ?? res.OrderID ?? res.order_id ?? "").trim();
  const meterToken = String(res.metertoken ?? res.MeterToken ?? res.token ?? res.pin ?? "").trim();

  const isBalanceIssue =
    rawCode === "412" ||
    rawCode === "415" ||
    rawCode === "416" ||
    rawCode === "417" ||
    isClubKonnectBalanceOutage(res);

  const needsCancelCodes = new Set(["412", "602", "603", "604"]);
  const pendingCodes = new Set(["100", "201", "300", "600", "601", "605", "606", "699"]);
  const terminalFailCodes = new Set(["199", "299", "399", "799", "899"]);

  const base = {
    statusCode: rawCode,
    status: rawStatus,
    remark: rawRemark,
    orderId,
    meterToken,
    isProviderBalanceIssue: isBalanceIssue,
  };

  // 1. Explicit failed statuses/codes (including 4xx, 5xx, 199/299/399/799/899, 602-604)
  if (
    needsCancelCodes.has(rawCode) ||
    terminalFailCodes.has(rawCode) ||
    rawCode.startsWith("4") ||
    rawCode.startsWith("5") ||
    rawStatus.includes("CANCEL") ||
    rawStatus.includes("ERROR") ||
    rawStatus.includes("REFUND") ||
    rawStatus.includes("FAIL") ||
    rawStatus.includes("INVALID") ||
    rawStatus.includes("REJECT") ||
    rawStatus.includes("MISSING") ||
    rawStatus.includes("MINIMUM") ||
    rawStatus.includes("NOT_AVAILABLE") ||
    rawStatus.includes("INSUFFICIENT") ||
    rawStatus.includes("LOW_")
  ) {
    return {
      ...base,
      outcome: "FAILED",
      isSuccess: false,
      isPending: false,
      isFailed: true,
      needsCancel: needsCancelCodes.has(rawCode) && Boolean(orderId),
      reason: CLUBKONNECT_STATUS_DESCRIPTIONS[rawCode] || rawRemark || rawStatus || "Transaction failed",
    };
  }

  // 2. Non-terminal statuses — NOTE: statusCode 201 ("ORDER_COMPLETED" + "Network Unresponsive") is PENDING!
  if (
    pendingCodes.has(rawCode) ||
    remarkUpper.includes("NETWORK UNRESPONSIVE") ||
    remarkUpper.includes("NO RESPONSE") ||
    remarkUpper.includes("AWAITING") ||
    rawStatus === "ORDER_RECEIVED" ||
    rawStatus === "ORDER_PROCESSING" ||
    rawStatus === "ORDER_ONHOLD" ||
    rawStatus === "ORDER_ON_HOLD"
  ) {
    return {
      ...base,
      outcome: "PENDING",
      isSuccess: false,
      isPending: true,
      isFailed: false,
      needsCancel: false,
      reason: CLUBKONNECT_STATUS_DESCRIPTIONS[rawCode] || rawRemark || "Order is still processing.",
    };
  }

  // 3. Strict Success Check: MUST have orderId AND statusCode === "200" AND non-failure remark
  const hasNegativeRemark =
    remarkUpper.includes("INVALID") ||
    remarkUpper.includes("FAILED") ||
    remarkUpper.includes("DECLINED") ||
    remarkUpper.includes("UNSUCCESSFUL") ||
    remarkUpper.includes("ERROR") ||
    remarkUpper.includes("CANCELLED") ||
    remarkUpper.includes("REJECTED") ||
    remarkUpper.includes("NOT FOUND") ||
    remarkUpper.includes("INSUFFICIENT") ||
    remarkUpper.includes("LOW BALANCE") ||
    remarkUpper.includes("UNRESPONSIVE");

  const statusGroupOk = rawStatus === "ORDER_COMPLETED" || rawStatus === "COMPLETED" || rawStatus === "";
  const isStrictSuccess = Boolean(orderId) && rawCode === "200" && statusGroupOk && !hasNegativeRemark;

  if (isStrictSuccess) {
    // Prepaid Electricity must have a real meter token (ClubKonnect sends dummy "000123" on initial 100)
    const isPrepaidElec = String(category).toLowerCase().includes("elect") && String(meterType) !== "02";
    if (isPrepaidElec && (!meterToken || meterToken === "000123")) {
      return {
        ...base,
        outcome: "PENDING",
        isSuccess: false,
        isPending: true,
        isFailed: false,
        needsCancel: false,
        reason: "Order completed at gateway but meter token is not ready yet; querying order status.",
      };
    }

    return {
      ...base,
      outcome: "SUCCESS",
      isSuccess: true,
      isPending: false,
      isFailed: false,
      needsCancel: false,
      reason: rawRemark || "Transaction completed successfully.",
    };
  }

  return {
    ...base,
    outcome: "FAILED",
    isSuccess: false,
    isPending: false,
    isFailed: true,
    needsCancel: false,
    reason: CLUBKONNECT_STATUS_DESCRIPTIONS[rawCode] || rawRemark || rawStatus || "Unrecognized provider status.",
  };
}

function isClubKonnectOrderSuccess(res, opts = {}) {
  return classifyClubKonnectResponse(res, opts).isSuccess;
}

function isClubKonnectOrderReceived(res, opts = {}) {
  return classifyClubKonnectResponse(res, opts).isPending;
}

function getClubKonnectCallbackUrl() {
  if (process.env.CLUBKONNECT_CALLBACK_URL) {
    return String(process.env.CLUBKONNECT_CALLBACK_URL).trim();
  }
  const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "";
  if (projectId) {
    return `https://us-central1-${projectId}.cloudfunctions.net/clubkonnectCallback`;
  }
  return "";
}

async function cancelClubKonnectOrder(requestId, orderId) {
  const userId = getClubKonnectUserId();
  const apiKey = getClubKonnectApiKey();
  const cancelUrl = orderId
    ? `https://www.nellobytesystems.com/APICancelV1.asp?UserID=${userId}&APIKey=${apiKey}&OrderID=${orderId}`
    : `https://www.nellobytesystems.com/APICancelV1.asp?UserID=${userId}&APIKey=${apiKey}&RequestID=${requestId}`;
  try {
    logger.info(`🚫 [ClubKonnect Order Cancel Attempt]: RequestID=${requestId}, OrderID=${orderId}`);
    const cancelRes = await fetchClubKonnectApi(cancelUrl, 10000);
    logger.info(`🚫 [ClubKonnect Order Cancel Result]:`, cancelRes);
    return cancelRes;
  } catch (err) {
    logger.error(`❌ [ClubKonnect Cancel Failed]:`, err);
    return { success: false, error: err };
  }
}

function isClubKonnectBalanceOutage(res) {
  if (!res) return false;
  const status = String(res.status || "").toUpperCase();
  const desc = String(
    res.description || res.msg || res.remark || "",
  ).toUpperCase();
  return (
    status.includes("INSUFFICIENT") ||
    status.includes("LOW_WALLET") ||
    status.includes("LOW_BALANCE") ||
    desc.includes("INSUFFICIENT") ||
    desc.includes("LOW BALANCE")
  );
}

function resolveProviderFailureReason(
  result,
  isProviderBalanceIssue,
  isNetworkOrHtmlError,
  defaultMsg = "Transaction failed",
) {
  if (isNetworkOrHtmlError) {
    return "Provider Connection Error / Invalid API Response";
  }
  if (isProviderBalanceIssue) {
    return "Insufficient Reseller Gateway Balance / Temporary Provider Maintenance";
  }
  const rawCode = String(result?.statuscode ?? result?.statusCode ?? result?.StatusCode ?? "").trim();
  const rawStatus = String(result?.status ?? result?.orderstatus ?? "").toUpperCase();
  const rawDesc = String(
    result?.description || result?.remark || result?.orderremark || result?.msg || "",
  );
  const descUpper = rawDesc.toUpperCase();

  if (
    rawStatus.includes("INVALID_CREDENTIALS") ||
    descUpper.includes("INVALID CREDENTIALS")
  ) {
    return "Provider authentication failed (INVALID_CREDENTIALS). Please check ClubKonnect API credentials and IP whitelist settings.";
  }
  if (
    rawStatus.includes("INVALID_METER") ||
    descUpper.includes("INVALID METER") ||
    descUpper.includes("INVALID ACCOUNT") ||
    rawStatus.includes("METER_NOT_FOUND") ||
    descUpper.includes("METER NOT FOUND")
  ) {
    return "Invalid meter / account number. Please verify your meter details with your distribution company.";
  }
  if (
    rawStatus.includes("INVALID_SMARTCARD") ||
    descUpper.includes("SMARTCARD") ||
    rawStatus.includes("INVALID_IUC") ||
    descUpper.includes("INVALID IUC")
  ) {
    return "Invalid decoder / smartcard IUC number. Please verify your decoder details.";
  }
  if (rawStatus.includes("INVALID_DATAPLAN") || rawStatus.includes("PACKAGE_NOT_AVAILABLE")) {
    return "Selected plan or package is temporarily unavailable on the provider gateway.";
  }
  if (
    rawCode === "409" ||
    rawStatus.includes("INVALID_RECIPIENT") ||
    rawStatus.includes("INVALID_PHONE") ||
    descUpper.includes("PHONE") ||
    descUpper.includes("INVALID MOBILE")
  ) {
    return "Invalid recipient phone number format.";
  }
  if (rawStatus.includes("MINIMUM_50")) {
    return "Minimum airtime order amount is ₦50.";
  }
  if (rawCode === "407" || rawStatus.includes("MINIMUM_100")) {
    return "Order amount is below the provider minimum (₦100).";
  }
  if (rawCode === "406" || rawStatus.includes("INVALID_AMOUNT") || descUpper.includes("AMOUNT")) {
    return rawDesc || "Invalid purchase amount specified for this service.";
  }
  if (rawCode && CLUBKONNECT_STATUS_DESCRIPTIONS[rawCode]) {
    return rawDesc || CLUBKONNECT_STATUS_DESCRIPTIONS[rawCode];
  }
  if (
    rawStatus.includes("MISSING_ORDERID") ||
    rawStatus.includes("ORDER_NOT_FOUND")
  ) {
    return (
      rawDesc ||
      "Provider gateway did not accept this transaction. Please verify your account/meter details."
    );
  }

  return (
    rawDesc ||
    (rawStatus !== "ORDER_COMPLETED" ? result?.status : null) ||
    defaultMsg
  );
}

async function verifyClubKonnectOrderStatus(requestId, orderId = null, opts = {}) {
  const userId = getClubKonnectUserId();
  const apiKey = getClubKonnectApiKey();
  const queryParam = orderId
    ? `OrderID=${encodeURIComponent(orderId)}`
    : `RequestID=${encodeURIComponent(requestId)}`;
  const queryUrl = `https://www.nellobytesystems.com/APIQueryV1.asp?UserID=${encodeURIComponent(userId)}&APIKey=${encodeURIComponent(apiKey)}&${queryParam}`;
  try {
    logger.info(
      `🔍 [2-Step Verification]: Querying order status for ${orderId ? `OrderID ${orderId}` : `RequestID ${requestId}`}...`,
    );
    const queryRes = await fetchClubKonnectApi(queryUrl, 10000);
    if (queryRes.success && queryRes.data) {
      const cls = classifyClubKonnectResponse(queryRes.data, opts);
      logger.info(
        `🔍 [2-Step Verification Result for ${requestId}]: outcome=${cls.outcome} statusCode=${cls.statusCode} isSuccess=${cls.isSuccess} isPending=${cls.isPending}`,
        queryRes.data,
      );
      return {
        checked: true,
        isSuccess: cls.isSuccess,
        isPending: cls.isPending,
        isFailed: cls.isFailed,
        needsCancel: cls.needsCancel,
        statusCode: cls.statusCode,
        reason: cls.reason,
        data: queryRes.data,
      };
    }
  } catch (err) {
    logger.error(`❌ [2-Step Verification Error for ${requestId}]:`, err);
  }
  return {
    checked: false,
    isSuccess: false,
    isPending: false,
    isFailed: false,
    needsCancel: false,
    statusCode: "",
    reason: "",
    data: null,
  };
}

async function fetchClubKonnectApi(targetUrl, timeoutMs = 15000) {
  const customHeaders = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 PayWaka/1.0",
    Accept: "application/json, text/plain, */*",
    "Cache-Control": "no-cache",
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  logger.info(
    `📡 [ClubKonnect API Outbound Request]: ${targetUrl.replace(/APIKey=[^&]+/i, "APIKey=***")}`,
  );

  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      headers: customHeaders,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const rawText = await res.text();
    logger.info(
      `📥 [ClubKonnect API Inbound Response (HTTP ${res.status})]: ${rawText.substring(0, 500)}`,
    );
    console.log("what's happening", rawText)

    if (!res.ok || rawText.trim().startsWith("<")) {
      return {
        success: false,
        error: new Error(`HTTP ${res.status}: Invalid HTML or Gateway Error`),
        rawText,
      };
    }

    try {
      const parsed = JSON.parse(rawText);
      return { success: true, data: parsed, rawText };
    } catch (parseErr) {
      return {
        success: true,
        data: { status: "RAW_RESPONSE", rawText },
        rawText,
      };
    }
  } catch (err) {
    clearTimeout(timeoutId);
    logger.error(`❌ [ClubKonnect API Fetch Failed]: ${err.message}`);
    return { success: false, error: err };
  }
}

/**
 * Real-Time Zero-Fee Settlement from User PSA to Merchant Account (100381242)
 * Sweeps the cost of bill/service purchases immediately into merchant account.
 */
export async function settleUserPsaToMerchantCore({
  uid,
  requestId,
  category,
  amountNaira,
  userDocData = {},
}) {
  const cleanId = String(requestId || "").replace(/[^a-zA-Z0-9]/g, "").replace(/^pwk/i, "");
  const sweepRef = `pwksweep${cleanId || Date.now()}`;
  const merchantId = getFlutterwaveMerchantId();
  const now = admin.firestore.FieldValue.serverTimestamp();
  const isoNow = new Date().toISOString();

  await db.collection("transfer_references").doc(sweepRef).set(
    {
      reference: sweepRef,
      requestId,
      type: "MERCHANT_SWEEP",
      uid,
      category,
      amount: Number(amountNaira),
      status: "INITIATED",
      createdAt: now,
    },
    { merge: true },
  ).catch(() => { });

  // Require live PSA accountReference — never simulate settlement in emulator or production
  if (!userDocData.accountReference) {
    const missingErr = "Missing user PSA accountReference for real-time merchant settlement.";
    logger.error(`❌ PSA Settlement skipped/failed for ${sweepRef}: ${missingErr}`);
    await Promise.all([
      db.collection("admin_settlement_sweeps").doc(sweepRef).set({
        sweepRef,
        requestId,
        uid,
        category,
        amount: Number(amountNaira),
        accountReference: "",
        merchantId,
        status: "SWEEP_FAILED",
        error: missingErr,
        createdAt: now,
        created_at: isoNow,
      }),
      db.collection("admin_failed_sweeps").doc(sweepRef).set({
        sweepRef,
        requestId,
        uid,
        category,
        amount: Number(amountNaira),
        accountReference: "",
        merchantId,
        error: missingErr,
        createdAt: now,
      }),
    ]);
    return { status: "failed", error: missingErr };
  }

  try {
    const flwSecKey = FLW_SECRET_KEY.value();
    logger.info(`⚡ [Real-Time PSA Settlement]: Transferring ₦${amountNaira} from PSA ${userDocData.accountReference} to merchant ${merchantId}`);

    const res = await fetch("https://api.flutterwave.com/v3/transfers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${flwSecKey}`,
        "Content-Type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        account_bank: "flutterwave",
        account_number: merchantId,
        amount: Number(amountNaira),
        currency: "NGN",
        debit_currency: "NGN",
        debit_subaccount: userDocData.accountReference,
        narration: `PayWaka Real-Time Settlement - ${category} - ${requestId}`,
        reference: sweepRef,
      }),
    });

    const flwResponse = await res.json();
    const isSuccess =
      flwResponse?.status === "success" ||
      flwResponse?.status === "NEW" ||
      flwResponse?.status === "PENDING";

    await db.collection("admin_settlement_sweeps").doc(sweepRef).set({
      sweepRef,
      requestId,
      uid,
      category,
      amount: Number(amountNaira),
      accountReference: userDocData.accountReference,
      merchantId,
      status: isSuccess ? "SETTLED_SUCCESSFULLY" : "SWEEP_FAILED",
      response: flwResponse,
      createdAt: now,
      created_at: isoNow,
    });

    if (!isSuccess) {
      logger.error(`❌ Instant settlement failed for ${sweepRef}:`, flwResponse);
      await db.collection("admin_failed_sweeps").doc(sweepRef).set({
        sweepRef,
        requestId,
        uid,
        category,
        amount: Number(amountNaira),
        accountReference: userDocData.accountReference,
        merchantId,
        error: flwResponse?.message || "Unknown error during settlement",
        response: flwResponse,
        createdAt: now,
      });
    }

    return { status: isSuccess ? "success" : "failed", response: flwResponse };
  } catch (err) {
    logger.error(`❌ Exception in settleUserPsaToMerchantCore for ${sweepRef}:`, err);
    await db.collection("admin_failed_sweeps").doc(sweepRef).set({
      sweepRef,
      requestId,
      uid,
      category,
      amount: Number(amountNaira),
      accountReference: userDocData.accountReference,
      merchantId,
      error: err.message,
      createdAt: now,
    });
    return { status: "error", error: err.message };
  }
}

async function recordPendingSettlement({
  uid,
  requestId,
  category,
  amount,
  provider = "ClubKonnect",
  userDocData = {},
}) {
  const dateKey = new Date().toISOString().split("T")[0];
  const now = admin.firestore.FieldValue.serverTimestamp();
  const isoNow = new Date().toISOString();

  await db
    .collection("admin_pending_settlements")
    .doc(requestId)
    .set({
      tx_ref: requestId,
      uid,
      userEmail: userDocData.email || "",
      accountReference: userDocData.accountReference || "",
      accountNumber: userDocData.accountNumber || "",
      bankCode: userDocData.bankCode || "035",
      bankName: userDocData.bankName || "Wema Bank PLC",
      barter_id: userDocData.barter_id || "",
      merchantId: getFlutterwaveMerchantId(),
      category,
      amount: Number(amount),
      provider,
      status: "PENDING_SWEEP", // PENDING_SWEEP, SETTLED_SUCCESSFULLY, CANCELLED_REFUNDED, SWEEP_FAILED
      dateKey,
      createdAt: now,
      created_at: isoNow,
    });
}

async function cancelPendingSettlement(requestId, failureReasonStr) {
  const dateKey = new Date().toISOString().split("T")[0];
  const now = admin.firestore.FieldValue.serverTimestamp();
  const isoNow = new Date().toISOString();

  await db
    .collection("admin_pending_settlements")
    .doc(requestId)
    .set(
      {
        status: "CANCELLED_REFUNDED",
        failureReason:
          failureReasonStr ||
          "Transaction failed and refunded to in-app wallet",
        dateKey,
        updatedAt: now,
        updated_at: isoNow,
      },
      { merge: true },
    );
}

// ==========================================
// TRANSACTION PIN SECURITY ENGINE
// ==========================================

const scryptAsync = util.promisify(crypto.scrypt);

// Weak-PIN blocklist: repeated digits (0000-9999), 1234, 4321, ascending, descending, and trivial patterns
const WEAK_PINS = new Set([
  // Repeating digits
  "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
  // Simple common pins
  "1234", "4321", "1212", "6969", "2580", "0852",
  // Ascending sequences
  "0123", "2345", "3456", "4567", "5678", "6789",
  // Descending sequences
  "9876", "8765", "7654", "6543", "5432", "3210"
]);

export function validatePinFormat(pin) {
  if (pin === undefined || pin === null || typeof pin !== "string" || !/^\d{4}$/.test(String(pin).trim())) {
    throw new HttpsError(
      "invalid-argument",
      "Transaction PIN must be exactly 4 digits (0-9)."
    );
  }
  const cleanPin = String(pin).trim();
  const d0 = Number(cleanPin[0]);
  const d1 = Number(cleanPin[1]);
  const d2 = Number(cleanPin[2]);
  const d3 = Number(cleanPin[3]);

  const isRepeating = cleanPin[0] === cleanPin[1] && cleanPin[1] === cleanPin[2] && cleanPin[2] === cleanPin[3];
  const isAscending = d1 === d0 + 1 && d2 === d1 + 1 && d3 === d2 + 1;
  const isDescending = d1 === d0 - 1 && d2 === d1 - 1 && d3 === d2 - 1;

  if (WEAK_PINS.has(cleanPin) || isRepeating || isAscending || isDescending) {
    throw new HttpsError(
      "invalid-argument",
      "This PIN is too common or predictable. Please choose a stronger 4-digit PIN."
    );
  }
  return cleanPin;
}

export function generatePinSalt() {
  return crypto.randomBytes(16).toString("hex");
}

export function getPinPepper(version = 1) {
  const vKey = `PIN_PEPPER_SECRET_V${version}`;

  if (process.env[vKey]) return process.env[vKey];

  const secretDef = PIN_PEPPER_SECRETS[version];
  if (secretDef) {
    try {
      const secretVal = secretDef.value();
      if (secretVal) return secretVal;
    } catch (_) { }
  }

  throw new Error(`PIN pepper not configured for version ${version}`);
}

export function deriveHmacPin(pin, pepper) {
  return crypto.createHmac("sha256", pepper).update(pin).digest("hex");
}

export async function hashTransactionPin(pin, salt, pepperVersion = 1) {
  const pepper = getPinPepper(pepperVersion);
  const hmacPin = deriveHmacPin(pin, pepper);
  const derivedKey = await scryptAsync(hmacPin, salt, 64);
  return derivedKey.toString("hex");
}

export async function verifyPinMatch(inputPin, salt, storedHash, pepperVersion = 1) {
  const pepper = getPinPepper(pepperVersion);
  const hmacPin = deriveHmacPin(inputPin, pepper);
  const computedBuf = await scryptAsync(hmacPin, salt, 64);
  const storedBuf = Buffer.from(storedHash, "hex");
  if (computedBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(computedBuf, storedBuf);
}

export async function sendPinSecurityNotification(uid, action) {
  try {
    const isChange = action === "PIN_CHANGED";
    const title = isChange
      ? "Security Alert: Transaction PIN Changed"
      : "Security Alert: Transaction PIN Reset";
    const body = isChange
      ? "Your PayWaka transaction PIN was just updated. If you did not make this change, please contact support immediately."
      : "Your PayWaka transaction PIN was reset following a security verification. If you did not initiate this reset, contact support immediately.";

    // 1. In-App Notification + FCM Push via shared NotificationService
    await notifyUserSafe({
      uid,
      title,
      message: body,
      type: "alert",
      category: "security",
      details: `Security action: ${isChange ? "PIN Changed" : "PIN Reset"}`,
      link: "/settings",
      metadata: { action },
      sendPush: true,
    });

    // 2. Fetch User Details for Email
    const userDoc = await db.collection("users").doc(uid).get();
    const userData = userDoc.exists ? (userDoc.data() || {}) : {};
    const userEmail = userData.userEmail || userData.email;
    const displayName = userData.userName || userData.firstName || "Valued Customer";

    // 3. Email Notification via Resend (Obsidian Emerald unified template)
    const resend = getResendClient();
    if (userEmail && resend) {
      try {
        const eventTime = new Date().toLocaleString("en-GB", {
          timeZone: "Africa/Lagos",
          dateStyle: "full",
          timeStyle: "short",
        });

        await resend.emails.send({
          from: getResendFromAddress(),
          to: userEmail,
          subject: title,
          attachments: [getPaywakaLogoAttachment()],
          html: getPinSecurityEmailHtml({
            displayName,
            actionLabel: isChange ? "Transaction PIN Changed" : "Transaction PIN Reset",
            bodyText: body.replace(/^Your PayWaka transaction PIN /i, "your PayWaka transaction PIN "),
            eventTime,
          }),
        });
        logger.info(`✉️ Security alert email dispatched to ${userEmail} for user ${uid}`);
      } catch (emailErr) {
        logger.warn(`Resend email notification failed for user ${uid}: ${emailErr.message}`);
      }
    }
  } catch (err) {
    logger.error(`Failed to process security notification for user ${uid}:`, err);
  }
}

export async function verifyUserPinCore(uid, rawPin) {
  if (!rawPin) {
    throw new HttpsError(
      "invalid-argument",
      "Transaction PIN is required to complete this transaction."
    );
  }
  const pin = String(rawPin).trim();
  if (!/^\d{4}$/.test(pin)) {
    throw new HttpsError(
      "invalid-argument",
      "Transaction PIN must be exactly 4 digits (0-9)."
    );
  }

  const pinCredRef = db.collection("users").doc(uid).collection("private_security").doc("pin_credentials");

  let verificationResult = null;

  await db.runTransaction(async (t) => {
    const credDoc = await t.get(pinCredRef);
    if (!credDoc.exists) {
      throw new HttpsError(
        "failed-precondition",
        "Transaction PIN has not been created yet. Please set up your 4-digit PIN first."
      );
    }

    const credData = credDoc.data() || {};
    let { hash, salt, attempts = 0, lockedUntil } = credData;

    const now = new Date();
    // Check temporary security lockout
    if (lockedUntil) {
      const lockDate = lockedUntil.toDate ? lockedUntil.toDate() : new Date(lockedUntil);
      if (lockDate > now) {
        const remainingMinutes = Math.ceil((lockDate.getTime() - now.getTime()) / (60 * 1000));
        throw new HttpsError(
          "resource-exhausted",
          `Security lockout: Too many failed PIN attempts. Account locked for your safety. Try again in ${remainingMinutes} minute${remainingMinutes > 1 ? "s" : ""}.`
        );
      } else {
        // Lockout expired: reset attempts counter so first wrong attempt does not immediately re-lock
        attempts = 0;
        lockedUntil = null;
      }
    }

    const isMatch = await verifyPinMatch(pin, salt, hash, credData.pepperVersion || 1);

    if (!isMatch) {
      const newAttempts = (Number(attempts) || 0) + 1;
      const updateData = {
        attempts: newAttempts,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      if (newAttempts >= 5) {
        const newLockDate = new Date(Date.now() + 15 * 60 * 1000);
        updateData.lockedUntil = admin.firestore.Timestamp.fromDate(newLockDate);
        t.update(pinCredRef, updateData);

        // Audit log entry for lockout event
        const auditRef = db.collection("admin_audit_logs").doc();
        t.set(auditRef, {
          uid,
          action: "PIN_LOCKOUT",
          timestamp: admin.firestore.FieldValue.serverTimestamp(),
        });

        verificationResult = {
          success: false,
          errorType: "lockout",
          message: "Security lockout: Too many failed PIN attempts. Your account has been locked for 15 minutes.",
        };
      } else {
        updateData.lockedUntil = null;
        t.update(pinCredRef, updateData);
        const remaining = 5 - newAttempts;
        verificationResult = {
          success: false,
          errorType: "mismatch",
          message: `Incorrect transaction PIN. ${remaining} attempt${remaining > 1 ? "s" : ""} remaining before temporary lockout.`,
        };
      }
    } else {
      // Success! Reset attempts to 0 and clear lockedUntil in Firestore
      if (credData.attempts > 0 || credData.lockedUntil || attempts > 0 || lockedUntil) {
        t.update(pinCredRef, {
          attempts: 0,
          lockedUntil: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      verificationResult = { success: true };
    }
  });

  if (!verificationResult?.success) {
    if (verificationResult?.errorType === "lockout") {
      throw new HttpsError("resource-exhausted", verificationResult.message);
    }
    throw new HttpsError("permission-denied", verificationResult?.message || "Incorrect transaction PIN.");
  }

  return true;
}

export const createTransactionPin = onCall({ cors: true, secrets: ALL_PIN_SECRETS }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required to create transaction PIN.");
  }

  const { pin } = request.data || {};
  const validPin = validatePinFormat(pin);

  const userRef = db.collection("users").doc(uid);
  const pinCredRef = userRef.collection("private_security").doc("pin_credentials");

  // Server-side check: Must reject if pin_credentials already exists
  const credDoc = await pinCredRef.get();
  if (credDoc.exists) {
    throw new HttpsError(
      "already-exists",
      "Transaction PIN already exists. Use the change PIN option in Settings or reset PIN if forgotten."
    );
  }

  const salt = generatePinSalt();
  const hash = await hashTransactionPin(validPin, salt, 1);

  const batch = db.batch();
  batch.set(pinCredRef, {
    hash,
    salt,
    pepperVersion: 1,
    attempts: 0,
    lockedUntil: null,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  batch.set(
    userRef,
    {
      hasTransactionPin: true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  // Write audit log
  const auditRef = db.collection("admin_audit_logs").doc();
  batch.set(auditRef, {
    uid,
    action: "PIN_CREATED",
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
  });

  await batch.commit();

  logger.info(`🔐 Transaction PIN securely created for user: ${uid}`);
  return { success: true, message: "Transaction PIN created successfully." };
});

export const changeTransactionPin = onCall({ cors: true, secrets: ALL_PIN_SECRETS }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required to change transaction PIN.");
  }

  const { currentPin, newPin } = request.data || {};
  if (!currentPin || typeof currentPin !== "string" || !/^\d{4}$/.test(String(currentPin).trim())) {
    throw new HttpsError("invalid-argument", "Current PIN must be exactly 4 digits.");
  }
  const validCurrentPin = String(currentPin).trim();
  const validNewPin = validatePinFormat(newPin);

  if (validCurrentPin === validNewPin) {
    throw new HttpsError(
      "invalid-argument",
      "New PIN must be different from your current PIN."
    );
  }

  // Verify current PIN (verifies timing-safe hash, tracks attempts and lockouts in transaction)
  await verifyUserPinCore(uid, validCurrentPin);

  const salt = generatePinSalt();
  const hash = await hashTransactionPin(validNewPin, salt, 1);

  const pinCredRef = db.collection("users").doc(uid).collection("private_security").doc("pin_credentials");
  const batch = db.batch();
  batch.set(pinCredRef, {
    hash,
    salt,
    pepperVersion: 1,
    attempts: 0,
    lockedUntil: null,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  batch.set(db.collection("users").doc(uid), {
    hasTransactionPin: true,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  // Write audit log
  const auditRef = db.collection("admin_audit_logs").doc();
  batch.set(auditRef, {
    uid,
    action: "PIN_CHANGED",
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
  });

  await batch.commit();

  // Send security notification to user (email, push, in-app) - isolated from PIN transaction
  try {
    await sendPinSecurityNotification(uid, "PIN_CHANGED");
  } catch (notifErr) {
    logger.warn(`Security notification dispatch failed for user ${uid}:`, notifErr);
  }

  logger.info(`🔐 Transaction PIN changed successfully for user: ${uid}`);
  return { success: true, message: "Transaction PIN changed successfully." };
});

export const resetTransactionPin = onCall({ cors: true, secrets: ALL_PIN_SECRETS }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required to reset transaction PIN.");
  }

  // Verify recent re-authentication window (fresh login within last 5 minutes = 300 seconds)
  const authTime = request.auth?.token?.auth_time;
  if (!authTime && !isEmulator) {
    throw new HttpsError(
      "unauthenticated",
      "Unable to verify recent authentication. Please re-authenticate and try again."
    );
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (authTime && (nowSeconds - authTime > 300)) {
    throw new HttpsError(
      "permission-denied",
      "Security requirement: Your login session is not fresh. Please enter your account password to verify your identity before resetting your PIN."
    );
  }

  const { newPin } = request.data || {};
  const validNewPin = validatePinFormat(newPin);

  const salt = generatePinSalt();
  const hash = await hashTransactionPin(validNewPin, salt, 1);

  const pinCredRef = db.collection("users").doc(uid).collection("private_security").doc("pin_credentials");
  const userRef = db.collection("users").doc(uid);

  const batch = db.batch();
  // Reset also clears attempts and lockedUntil
  batch.set(pinCredRef, {
    hash,
    salt,
    pepperVersion: 1,
    attempts: 0,
    lockedUntil: null,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  batch.set(userRef, {
    hasTransactionPin: true,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  // Write audit log
  const auditRef = db.collection("admin_audit_logs").doc();
  batch.set(auditRef, {
    uid,
    action: "PIN_RESET",
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
  });

  await batch.commit();

  // Send security notification to user (email, push, in-app) - isolated from PIN transaction
  try {
    await sendPinSecurityNotification(uid, "PIN_RESET");
  } catch (notifErr) {
    logger.warn(`Security notification dispatch failed for user ${uid}:`, notifErr);
  }

  logger.info(`🔐 Transaction PIN securely reset for user: ${uid}`);
  return { success: true, message: "Transaction PIN reset successfully." };
});

export const verifyTransactionPin = onCall({ cors: true, secrets: ALL_PIN_SECRETS }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required to verify transaction PIN.");
  }

  const { pin } = request.data || {};
  await verifyUserPinCore(uid, pin);
  return { success: true, valid: true };
});

/**
 * Idempotently awards points for eligible completed transactions.
 * Approved Business Rule: ₦50 eligible spend = 1 point (Math.floor(amount / 50)).
 * Eligible categories: Airtime, Data, Electricity, Cable.
 * 
 * Double-layer update:
 * 1. Append-only Points Ledger: users/{uid}/points/earn_{requestId}
 * 2. Aggregate Spendable Balance: users/{uid}.points (atomic increment)
 * 3. Idempotency: users/{uid}/Transactions/{requestId}.points_awarded flag + ledger doc existence
 */
export async function awardTransactionPointsCore({ uid, requestId, category, amount }) {
  const numAmount = Number(amount || 0);
  if (!uid || !requestId || numAmount < 50) {
    return { pointsEarned: 0, awarded: false };
  }

  const pointsAwarded = Math.floor(numAmount / 50);
  if (pointsAwarded <= 0) {
    return { pointsEarned: 0, awarded: false };
  }

  const userRef = db.collection("users").doc(uid);
  const ledgerDocRef = userRef.collection("points").doc(`earn_${requestId}`);
  const txDocRef = userRef.collection("Transactions").doc(requestId);

  try {
    let alreadyAwarded = false;
    await db.runTransaction(async (t) => {
      const [ledgerSnap, txSnap] = await Promise.all([
        t.get(ledgerDocRef),
        t.get(txDocRef),
      ]);

      const txData = txSnap.exists ? txSnap.data() : {};
      if (ledgerSnap.exists || txData.points_awarded) {
        alreadyAwarded = true;
        return;
      }

      // 1. Update aggregate spendable balance
      t.set(
        userRef,
        {
          points: admin.firestore.FieldValue.increment(pointsAwarded),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      // 2. Append-only ledger record
      t.set(ledgerDocRef, {
        type: "transaction_earn",
        points: pointsAwarded,
        direction: "credit",
        source: String(category).toLowerCase(),
        referenceId: requestId,
        amountNaira: numAmount,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // 3. Mark transaction doc as points awarded
      if (txSnap.exists) {
        t.set(
          txDocRef,
          {
            points_awarded: true,
            points_amount: pointsAwarded,
            points_awarded_at: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
    });

    if (alreadyAwarded) {
      logger.info(`ℹ️ Points already awarded for transaction ${requestId}. Skipped.`);
      return { pointsEarned: pointsAwarded, awarded: false, duplicate: true };
    }

    logger.info(`🎉 Awarded ${pointsAwarded} points to user ${uid} for ${category} (₦${numAmount}).`);
    return { pointsEarned: pointsAwarded, awarded: true };
  } catch (err) {
    logger.error(`❌ Failed to award transaction points for ${requestId}:`, err);
    return { pointsEarned: 0, awarded: false, error: err.message };
  }
}

let _cashbackServiceInstance = null;
function getCashbackService() {
  if (!_cashbackServiceInstance) {
    _cashbackServiceInstance = createCashbackService({
      db,
      stripUndefined,
      writeUpperLevelTransaction,
      generatePaywakaRef,
      settleUserPsaToMerchantCore,
      recordPendingSettlement,
      cancelPendingSettlement,
      awardTransactionPointsCore,
      awardQualifiedReferralBonusCore,
      verifyUserPinCore,
      verifyClubKonnectOrderStatus,
      cancelClubKonnectOrder,
      getFlutterwaveMerchantId,
      FLW_SECRET_KEY,
      assertWholeNairaKobo,
      getPricingConfigCore,
      calculatePlanPricing,
    });
  }
  return _cashbackServiceInstance;
}

/**
 * Unified execution orchestrator for ClubKonnect VTU & Bill purchases (Airtime, Data, Electricity, Cable).
 * Enforces:
 * 1. Atomic reservation of existing cashback (C) + main wallet (W) against Total Payable (Face + Fee).
 * 2. Full face value P sent to ClubKonnect & stored canonically on transaction `amount`.
 * 3. Order_Received (100) / OnHold held as PENDING until callback or APIQueryV1 verification.
 * 4. Earned cashback credited ONLY on COMPLETED orders AND suppressed to ₦0 if W === 0 (100% cashback funded).
 * 5. Merchant PSA sweep transfers ONLY W (never P) when W > 0.
 * 6. Confirmed failures refund BOTH +W and +C idempotently.
 */
async function executeClubKonnectPurchase({
  uid,
  category,
  provider,
  meterType = "01",
  faceAmountNaira,
  actualProviderCostNaira = null,
  baseDataCashbackNaira = null,
  useCashback = false,
  idempotencyKey = null,
  buildUrl,
  txBaseFields = {},
  serviceSubcollection = null,
  buildServiceSubdoc = null,
  defaultFailureMsg = "Transaction failed",
  extractSuccessExtra = null,
}) {
  const cbService = getCashbackService();
  const billCfg = await cbService.getBillPricingConfigCore();
  const cleanIdempKey =
    typeof idempotencyKey === "string" && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : "";
  const requestId = cleanIdempKey
    ? `pwk${crypto
      .createHash("sha256")
      .update(`${uid}:${category}:${cleanIdempKey}`)
      .digest("hex")
      .slice(0, 20)}`
    : generatePaywakaRef("default");

  let reservation;
  try {
    reservation = await cbService.reservePurchaseFundsCore({
      uid,
      requestId,
      category,
      provider,
      faceAmountNaira,
      actualProviderCostNaira,
      baseDataCashbackNaira,
      useCashback: Boolean(useCashback),
      config: billCfg,
      txBaseFields,
    });
  } catch (err) {
    logger.error(`Pre-debit reservation failed for ${category} (${requestId}):`, err);
    throw new HttpsError("failed-precondition", err.message || "Balance deduction failed.");
  }

  if (reservation?.duplicate) {
    const existingTx = reservation.existingTx || {};
    const existingStatus = String(existingTx.status || "").toLowerCase();
    logger.info(
      `⚡ [Idempotent Purchase Replay]: ${category} requestId=${requestId}, status=${existingStatus}`,
    );
    if (existingStatus === "completed") {
      return {
        status: "success",
        duplicate: true,
        message: `${category} purchase already completed`,
        data: existingTx.response || {},
        tx_ref: requestId,
        chargedAmount: Number(existingTx.amount || faceAmountNaira || 0),
        feeCharged: Number(existingTx.feeCharged || 0),
        totalPayable: Number(existingTx.totalPayable || existingTx.amount || 0),
        cashbackApplied: Number(existingTx.cashbackApplied || 0),
        walletContribution: Number(existingTx.walletContribution ?? existingTx.amount ?? 0),
        cashbackEarned: Number(existingTx.cashbackEarned || 0),
        pointsEarned: Number(existingTx.points_amount || 0),
        ...(existingTx.token
          ? {
            token: existingTx.token,
            tokenPin: existingTx.tokenPin || existingTx.token,
            units: existingTx.units || "",
          }
          : {}),
      };
    }
    if (existingStatus === "pending") {
      return {
        status: "pending",
        duplicate: true,
        message:
          "Order received by provider and is processing. Any earned cashback will be credited automatically once completed.",
        tx_ref: requestId,
        orderId: existingTx.orderId || null,
        chargedAmount: Number(existingTx.amount || faceAmountNaira || 0),
        feeCharged: Number(existingTx.feeCharged || 0),
        totalPayable: Number(existingTx.totalPayable || existingTx.amount || 0),
        cashbackApplied: Number(existingTx.cashbackApplied || 0),
        walletContribution: Number(existingTx.walletContribution ?? existingTx.amount ?? 0),
        cashbackEarned: 0,
        data: existingTx.response || {},
      };
    }
    return {
      status: "provider_error",
      duplicate: true,
      message: existingTx.failureReason || defaultFailureMsg,
      tx_ref: requestId,
      refunded: Boolean(existingTx.refunded),
      cashbackRestored: Number(existingTx.cashbackApplied || 0),
      walletRefunded: Number(existingTx.walletContribution ?? existingTx.amount ?? 0),
      data: existingTx.response || {},
    };
  }

  const { userData: cachedUserData, pricing } = reservation;
  const callbackUrl = getClubKonnectCallbackUrl();
  const callbackQuery = callbackUrl ? `&CallBackURL=${encodeURIComponent(callbackUrl)}` : "";
  const primaryUrl = `${buildUrl(requestId)}${callbackQuery}`;

  let result;
  let isSuccess = false;
  let isPending = false;
  let isProviderBalanceIssue = false;
  let isNetworkOrHtmlError = false;
  let needsCancel = false;
  let failureReasonOverride = "";
  let pendingStatusOverride = "PENDING_PROVIDER_CALLBACK";

  const fetchRes = await fetchClubKonnectApi(primaryUrl);
  let isInvalidCredentials = false;
  if (!fetchRes.success) {
    logger.error(`${category} API fetch error for ${requestId}:`, fetchRes.error);
    isSuccess = false;
    isNetworkOrHtmlError = true;
    result = {
      status: "NETWORK_ERROR",
      description: fetchRes.error?.message || "Provider connection failed",
    };

    // H2: Requery ClubKonnect by RequestID before deciding to refund vs hold pending
    await new Promise((r) => setTimeout(r, 1500));
    const netCheck = await verifyClubKonnectOrderStatus(requestId, null, {
      category,
      meterType,
    });
    if (netCheck.data) {
      result = netCheck.data;
    }
    if (netCheck.isSuccess) {
      logger.info(`✅ [Network-Error Requery Succeeded]: ${category} fulfilled for ${requestId}!`);
      isSuccess = true;
      isPending = false;
      isNetworkOrHtmlError = false;
    } else if (netCheck.needsCancel) {
      isSuccess = false;
      isPending = false;
      needsCancel = true;
      failureReasonOverride = netCheck.reason || "";
    } else if (netCheck.checked && netCheck.isFailed && !netCheck.isPending) {
      isSuccess = false;
      isPending = false;
      failureReasonOverride = netCheck.reason || "";
    } else {
      // Gateway unreachable or order status indeterminate: hold PENDING for sweeper (never blind-refund)
      isSuccess = false;
      isPending = true;
      pendingStatusOverride = "NETWORK_TIMEOUT_PENDING_REQUERY";
    }
  } else {
    result = fetchRes.data;
    logger.info(`📡 [${category} RAW PROVIDER RESPONSE (${requestId})]:`, result);
    const cls = classifyClubKonnectResponse(result, { category, meterType });
    isInvalidCredentials =
      cls.statusCode === "400" || cls.status.includes("INVALID_CREDENTIALS");
    isSuccess = cls.isSuccess;
    isPending = cls.isPending;
    isProviderBalanceIssue = cls.isProviderBalanceIssue;
    needsCancel = cls.needsCancel;
    failureReasonOverride = cls.reason || "";
  }

  // Query OrderID/RequestID if primary call is not strictly COMPLETED (200) — or if completed without amountcharged
  const initialOrderId = result?.orderid || result?.order_id || result?.OrderID || null;
  if (!isSuccess && !isInvalidCredentials && !needsCancel && !isNetworkOrHtmlError) {
    const delays = [1400, 2200];
    for (let attempt = 0; attempt < delays.length; attempt++) {
      logger.warn(
        `⚠️ ${category} call status not yet terminal success for ${requestId} (isPending=${isPending}, attempt=${attempt + 1}/${delays.length}). Querying APIQueryV1...`,
      );
      await new Promise((r) => setTimeout(r, delays[attempt]));
      const stepCheck = await verifyClubKonnectOrderStatus(requestId, initialOrderId, {
        category,
        meterType,
      });

      if (stepCheck.data) {
        result = stepCheck.data;
      }

      if (stepCheck.isSuccess) {
        logger.info(`✅ [Step 2 Check Succeeded]: ${category} fulfilled for ${requestId}!`);
        isSuccess = true;
        isPending = false;
        isProviderBalanceIssue = false;
        needsCancel = false;
        break;
      } else if (stepCheck.needsCancel) {
        isSuccess = false;
        isPending = false;
        needsCancel = true;
        failureReasonOverride = stepCheck.reason || "";
        isProviderBalanceIssue = isProviderBalanceIssue || stepCheck.statusCode === "412";
        break;
      } else if (stepCheck.isPending) {
        isPending = true;
        // Keep polling one more time in case operator responds quickly
      } else if (stepCheck.checked && stepCheck.isFailed) {
        isSuccess = false;
        isPending = false;
        failureReasonOverride = stepCheck.reason || "";
        break;
      } else if (!stepCheck.checked && !isPending) {
        isPending = false;
        break;
      }
    }
  } else if (
    isSuccess &&
    initialOrderId &&
    !actualProviderCostNaira &&
    !result?.amountcharged &&
    !result?.amount_charged
  ) {
    // Enrich actual provider debit (amountcharged) from APIQueryV1 when synchronous response omits it
    const enrichRes = await verifyClubKonnectOrderStatus(requestId, initialOrderId, {
      category,
      meterType,
    });
    if (enrichRes.checked && enrichRes.data) {
      result = { ...enrichRes.data, ...result, ...enrichRes.data };
    }
  }

  if (isPending && !isSuccess) {
    const pendingRes = await cbService.keepPurchasePendingCore({
      uid,
      requestId,
      category,
      provider,
      ckResult: result,
      statusOverride: pendingStatusOverride,
    });
    return {
      status: "pending",
      message:
        "Order received by provider and is processing. Any earned cashback will be credited automatically once completed.",
      tx_ref: requestId,
      orderId: pendingRes.orderId,
      chargedAmount: pricing.faceAmount,
      feeCharged: pricing.feeCharged,
      totalPayable: pricing.totalPayable,
      cashbackApplied: pricing.funding.cashbackApplied,
      walletContribution: pricing.funding.walletContribution,
      cashbackExpected: pricing.cashbackGiven,
      cashbackEarned: 0,
      data: result,
    };
  }

  if (!isSuccess) {
    if (needsCancel) {
      const cancelOrderId =
        result?.orderid || result?.order_id || result?.OrderID || initialOrderId || null;
      if (cancelOrderId) {
        await cancelClubKonnectOrder(requestId, cancelOrderId);
      }
    }

    const failureReasonStr =
      failureReasonOverride ||
      resolveProviderFailureReason(
        result,
        isProviderBalanceIssue,
        isNetworkOrHtmlError,
        defaultFailureMsg,
      );

    await cbService.refundPurchaseFundsCore({
      uid,
      requestId,
      category,
      ckResult: result,
      failureReasonStr,
      isReversal: false,
      extraFailedFields: txBaseFields,
    });

    await notifyUserSafe({
      uid,
      title: `${category} Purchase Refunded`,
      message: `Your ₦${Number(pricing.faceAmount || 0).toLocaleString("en-NG")} ${provider} ${category.toLowerCase()} order could not complete and was refunded.`,
      type: "alert",
      category: "bill",
      details: `Ref: ${requestId}`,
      link: "/wallet",
    });

    return {
      status: "provider_error",
      message: isProviderBalanceIssue
        ? "We're experiencing temporary service maintenance on our provider gateway. Your PayWaka wallet and cashback were NOT charged (and have been safely refunded). Please try again shortly!"
        : failureReasonStr,
      tx_ref: requestId,
      refunded: true,
      cashbackRestored: pricing.funding.cashbackApplied,
      walletRefunded: pricing.funding.walletContribution,
      data: result,
    };
  }

  const extraSuccessFields = extractSuccessExtra ? extractSuccessExtra(result, pricing) : {};
  const subdocData = buildServiceSubdoc ? buildServiceSubdoc(result, pricing) : null;

  const finalRes = await cbService.finalizePurchaseSuccessCore({
    uid,
    requestId,
    category,
    provider,
    ckResult: result,
    faceAmountNaira: pricing.faceAmount,
    baseDataCashbackNaira,
    actualCostOverrideNaira: actualProviderCostNaira,
    useCashback: Boolean(useCashback),
    userDocData: cachedUserData,
    extraSuccessFields,
    serviceSubcollection,
    serviceSubdocData: subdocData,
  });

  const meterTokenDetail = extraSuccessFields?.token
    ? `Token: ${extraSuccessFields.token} · Ref: ${requestId}`
    : `Ref: ${requestId}`;
  await notifyUserSafe({
    uid,
    title: `${category} Purchase Successful`,
    message: `${provider} ${category.toLowerCase()} of ₦${Number(pricing.faceAmount || 0).toLocaleString("en-NG")} completed${finalRes.pointsEarned > 0 ? ` (+${finalRes.pointsEarned} pts)` : ""}.`,
    type: "success",
    category: "bill",
    details: meterTokenDetail,
    link: `/Receipts/${requestId}/${uid}`,
  });

  return {
    status: "success",
    message: `${category} purchase successful`,
    data: result,
    tx_ref: requestId,
    chargedAmount: pricing.faceAmount,
    feeCharged: pricing.feeCharged,
    totalPayable: pricing.totalPayable,
    cashbackApplied: pricing.funding.cashbackApplied,
    walletContribution: pricing.funding.walletContribution,
    cashbackEarned: finalRes.cashbackEarned,
    pointsEarned: finalRes.pointsEarned,
    ...extraSuccessFields,
  };
}

// 1. BUY AIRTIME
export const clubkonnectBuyAirtime = onCall({ cors: true, secrets: ALL_PIN_SECRETS }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError(
      "unauthenticated",
      "Authentication required to perform airtime purchase.",
    );
  }
  const { network, phone, amount, pin, useCashback = false, idempotencyKey = null } = request.data || {};
  const numAmount = Number(amount || 0);
  if (!network || !phone || !numAmount || numAmount < 50) {
    throw new HttpsError(
      "invalid-argument",
      "Network, valid phone number, and minimum ₦50 airtime amount are required.",
    );
  }

  await verifyUserPinCore(uid, pin);

  const userId = getClubKonnectUserId();
  const apiKey = getClubKonnectApiKey();
  const networkCode = getClubKonnectNetworkCode(network);
  const netUpper = String(network).toUpperCase();

  return await executeClubKonnectPurchase({
    uid,
    category: "Airtime",
    provider: netUpper,
    faceAmountNaira: numAmount,
    useCashback: Boolean(useCashback),
    idempotencyKey,
    buildUrl: (requestId) =>
      `https://www.nellobytesystems.com/APIAirtimeV1.asp?UserID=${encodeURIComponent(userId)}&APIKey=${encodeURIComponent(apiKey)}&MobileNetwork=${encodeURIComponent(networkCode)}&Amount=${encodeURIComponent(numAmount)}&MobileNumber=${encodeURIComponent(String(phone).trim())}&RequestID=${encodeURIComponent(requestId)}`,
    txBaseFields: {
      title: `${network} Airtime Recharge`,
      narration: `Airtime Recharge (${network})`,
      network: netUpper,
      phone,
      customerId: phone,
    },
    serviceSubcollection: "airtime",
    buildServiceSubdoc: () => ({
      network: netUpper,
      phone,
      amount: numAmount,
    }),
    defaultFailureMsg: "Airtime recharge failed",
  });
});

// 2. BUY DATA
export const clubkonnectBuyData = onCall({ cors: true, secrets: ALL_PIN_SECRETS }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError(
      "unauthenticated",
      "Authentication required to purchase data.",
    );
  }
  const { network, plan, phone, pin, useCashback = false, idempotencyKey = null } = request.data || {};
  if (!network || !plan || !phone) {
    throw new HttpsError(
      "invalid-argument",
      "Network, plan code, and phone number are required.",
    );
  }

  await verifyUserPinCore(uid, pin);

  const netUpper = String(network).toUpperCase();
  const planCodeStr = String(plan).trim();

  // 1. Server-side purchase-time price recomputation
  const config = await getPricingConfigCore();
  const planDocRef = db.collection("data_plan_pricing").doc(`${netUpper}_${planCodeStr}`);
  const planDocSnap = await planDocRef.get();

  let costPrice = 0;
  let competitorPrice = null;
  let customDisplayPrice = null;
  let overrideMode = "AUTOMATIC";
  let planDataName = request.data?.planName || "";

  if (planDocSnap.exists) {
    const planData = planDocSnap.data() || {};
    costPrice = Number(planData.costPrice || 0);
    competitorPrice = planData.competitorPrice;
    customDisplayPrice = planData.customDisplayPrice;
    overrideMode = planData.overrideMode || "AUTOMATIC";
    if (!planDataName) {
      planDataName = planData.planName || planData.name || "";
    }
  } else {
    try {
      const userId = getClubKonnectUserId();
      const res = await fetch(`https://www.nellobytesystems.com/APIDatabundlePlansV2.asp?UserID=${userId}`);
      const rawData = typeof res.json === "function" ? await res.json() : JSON.parse(await res.text());
      const mobileNetworkObj = rawData?.MOBILE_NETWORK || {};
      let rawPlans = [];
      if (netUpper.includes("MTN") && mobileNetworkObj.MTN) rawPlans = mobileNetworkObj.MTN[0]?.PRODUCT || [];
      else if (netUpper.includes("GLO") && mobileNetworkObj.Glo) rawPlans = mobileNetworkObj.Glo[0]?.PRODUCT || [];
      else if (netUpper.includes("AIRTEL") && mobileNetworkObj.Airtel) rawPlans = mobileNetworkObj.Airtel[0]?.PRODUCT || [];
      else if ((netUpper.includes("9MOB") || netUpper.includes("ETISALAT")) && (mobileNetworkObj.m_9mobile || mobileNetworkObj["9mobile"])) {
        rawPlans = (mobileNetworkObj.m_9mobile || mobileNetworkObj["9mobile"])[0]?.PRODUCT || [];
      }
      const matched = rawPlans.find((p) => String(p.PRODUCT_ID || p.PRODUCT_CODE).trim() === planCodeStr);
      if (matched) {
        costPrice = Number(matched.PRODUCT_AMOUNT || 0);
        if (!planDataName) {
          planDataName = matched.PRODUCT_NAME || "";
        }
      }
    } catch (err) {
      logger.error("Error fetching fallback plan cost:", err);
    }
  }

  if (!costPrice || costPrice <= 0) {
    throw new HttpsError("invalid-argument", "Invalid data plan or cost price unavailable.");
  }

  const pricingResult = calculatePlanPricing(
    costPrice,
    netUpper,
    competitorPrice,
    customDisplayPrice,
    overrideMode,
    config,
  );

  const numAmount = pricingResult.displayPrice;
  const userId = getClubKonnectUserId();
  const apiKey = getClubKonnectApiKey();
  const networkCode = getClubKonnectNetworkCode(network);

  return await executeClubKonnectPurchase({
    uid,
    category: "Data",
    provider: netUpper,
    faceAmountNaira: numAmount,
    actualProviderCostNaira: pricingResult.costPrice,
    baseDataCashbackNaira: Number(pricingResult.cashbackAmount || 0),
    useCashback: Boolean(useCashback),
    idempotencyKey,
    buildUrl: (requestId) =>
      `https://www.nellobytesystems.com/APIDatabundleV1.asp?UserID=${encodeURIComponent(userId)}&APIKey=${encodeURIComponent(apiKey)}&MobileNetwork=${encodeURIComponent(networkCode)}&DataPlan=${encodeURIComponent(planCodeStr)}&MobileNumber=${encodeURIComponent(String(phone).trim())}&RequestID=${encodeURIComponent(requestId)}`,
    txBaseFields: {
      title: `${netUpper} Data Bundle`,
      narration: `Data Purchase (${netUpper})`,
      network: netUpper,
      planName: planDataName || planCodeStr,
      planCode: planCodeStr,
      costPrice: pricingResult.costPrice,
      isHero: pricingResult.isHero,
      phone,
      customerId: phone,
    },
    defaultFailureMsg: "Data plan purchase failed",
  });
});

// 3. PAY ELECTRICITY
export const clubkonnectPayElectricity = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (request) => {
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
    const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
    if (!uid) {
      throw new HttpsError(
        "unauthenticated",
        "Authentication required to perform electricity payment.",
      );
    }
    const { company, meterType, meterNo, amount, phone, pin, useCashback = false, idempotencyKey = null } =
      request.data || {};
    const numAmount = Number(amount || 0);
    if (!company || !meterNo || !numAmount || numAmount <= 0) {
      throw new HttpsError(
        "invalid-argument",
        "Electricity company, meter number, and valid positive amount are required.",
      );
    }

    await verifyUserPinCore(uid, pin);

    const userId = getClubKonnectUserId();
    const apiKey = getClubKonnectApiKey();
    const typeParam = meterType === "02" ? "02" : "01";
    const disco = normalizeClubKonnectDisco(company);

    return await executeClubKonnectPurchase({
      uid,
      category: "Electricity",
      provider: disco.label,
      meterType: typeParam,
      faceAmountNaira: numAmount,
      useCashback: Boolean(useCashback),
      idempotencyKey,
      buildUrl: (requestId) =>
        `https://www.nellobytesystems.com/APIElectricityV1.asp?UserID=${encodeURIComponent(userId)}&APIKey=${encodeURIComponent(apiKey)}&ElectricCompany=${encodeURIComponent(disco.code)}&MeterType=${encodeURIComponent(typeParam)}&MeterNo=${encodeURIComponent(String(meterNo).trim())}&Amount=${encodeURIComponent(numAmount)}&PhoneNo=${encodeURIComponent(String(phone || "").trim())}&RequestID=${encodeURIComponent(requestId)}`,
      txBaseFields: {
        title: `${disco.label} Electricity Token`,
        narration: `Electricity Payment (${disco.label})`,
        company: disco.label,
        companyCode: disco.code,
        meterType: typeParam === "02" ? "Postpaid" : "Prepaid",
        meterNo,
        customerId: meterNo,
      },
      extractSuccessExtra: (ckRes) => {
        const rawToken =
          ckRes?.metertoken || ckRes?.MeterToken || ckRes?.token || ckRes?.pin || "";
        const tokenValue = rawToken && rawToken !== "000123" ? rawToken : "";
        return {
          token: tokenValue,
          tokenPin: tokenValue,
          units: ckRes?.units || ckRes?.Units || "",
        };
      },
      serviceSubcollection: "utility",
      buildServiceSubdoc: (ckRes, pricing) => {
        const rawToken =
          ckRes?.metertoken || ckRes?.MeterToken || ckRes?.token || ckRes?.pin || "";
        return {
          billType: "electricity",
          provider: disco.label,
          providerCode: disco.code,
          amount: numAmount,
          fee: pricing.feeCharged,
          totalPayable: pricing.totalPayable,
          customerId: meterNo,
          token: rawToken && rawToken !== "000123" ? rawToken : "",
        };
      },
      defaultFailureMsg: "Electricity payment failed",
    });
  },
);

// Rigorously verified server-side fallback catalog matching live ClubKonnect specifications
const FALLBACK_CABLE_PACKAGES = {
  GOTV: [
    { id: "gotv-smallie", name: "GOtv Smallie - Monthly", amount: 1900, package_code: "gotv-smallie", item_code: "gotv-smallie", short_name: "GOtv Smallie - Monthly - ₦1,900" },
    { id: "gotv-smallie-3months", name: "GOtv Smallie - Quarterly", amount: 5100, package_code: "gotv-smallie-3months", item_code: "gotv-smallie-3months", short_name: "GOtv Smallie - Quarterly - ₦5,100" },
    { id: "gotv-smallie-1year", name: "GOtv Smallie - Yearly", amount: 15000, package_code: "gotv-smallie-1year", item_code: "gotv-smallie-1year", short_name: "GOtv Smallie - Yearly - ₦15,000" },
    { id: "gotv-jinja", name: "GOtv Jinja", amount: 3900, package_code: "gotv-jinja", item_code: "gotv-jinja", short_name: "GOtv Jinja - ₦3,900" },
    { id: "gotv-jolli", name: "GOtv Jolli", amount: 5800, package_code: "gotv-jolli", item_code: "gotv-jolli", short_name: "GOtv Jolli - ₦5,800" },
    { id: "gotv-max", name: "GOtv Max", amount: 8500, package_code: "gotv-max", item_code: "gotv-max", short_name: "GOtv Max - ₦8,500" },
    { id: "gotv-supa", name: "GOtv Supa", amount: 11400, package_code: "gotv-supa", item_code: "gotv-supa", short_name: "GOtv Supa - ₦11,400" },
    { id: "gotv-supa-plus", name: "GOtv Supa Plus", amount: 16800, package_code: "gotv-supa-plus", item_code: "gotv-supa-plus", short_name: "GOtv Supa Plus - ₦16,800" },
  ],
  DSTV: [
    { id: "dstv-padi", name: "DStv Padi", amount: 4400, package_code: "dstv-padi", item_code: "dstv-padi", short_name: "DStv Padi - ₦4,400" },
    { id: "dstv-yanga", name: "DStv Yanga", amount: 6000, package_code: "dstv-yanga", item_code: "dstv-yanga", short_name: "DStv Yanga - ₦6,000" },
    { id: "dstv-confam", name: "DStv Confam", amount: 11000, package_code: "dstv-confam", item_code: "dstv-confam", short_name: "DStv Confam - ₦11,000" },
    { id: "dstv-compact", name: "DStv Compact", amount: 19000, package_code: "dstv-compact", item_code: "dstv-compact", short_name: "DStv Compact - ₦19,000" },
    { id: "dstv-compact-plus", name: "DStv Compact Plus", amount: 30000, package_code: "dstv-compact-plus", item_code: "dstv-compact-plus", short_name: "DStv Compact Plus - ₦30,000" },
    { id: "dstv-premium", name: "DStv Premium", amount: 44000, package_code: "dstv-premium", item_code: "dstv-premium", short_name: "DStv Premium - ₦44,000" },
  ],
  STARTIMES: [
    { id: "nova", name: "Nova (Antenna) - 1 Month", amount: 2100, package_code: "nova", item_code: "nova", short_name: "Nova (Antenna) - ₦2,100" },
    { id: "basic", name: "Basic (Antenna) - 1 Month", amount: 3700, package_code: "basic", item_code: "basic", short_name: "Basic (Antenna) - ₦3,700" },
    { id: "smart", name: "Basic (Dish) - 1 Month", amount: 4700, package_code: "smart", item_code: "smart", short_name: "Basic (Dish) - ₦4,700" },
    { id: "classic", name: "Classic (Antenna) - 1 Month", amount: 6000, package_code: "classic", item_code: "classic", short_name: "Classic (Antenna) - ₦6,000" },
    { id: "super", name: "Super (Dish) - 1 Month", amount: 9800, package_code: "super", item_code: "super", short_name: "Super (Dish) - ₦9,800" },
  ],
  SHOWMAX: [
    { id: "showmax-entertainment", name: "Showmax Entertainment", amount: 2900, package_code: "showmax-entertainment", item_code: "showmax-entertainment", short_name: "Showmax Entertainment - ₦2,900" },
    { id: "showmax-premier-league", name: "Showmax Premier League", amount: 3200, package_code: "showmax-premier-league", item_code: "showmax-premier-league", short_name: "Showmax Premier League - ₦3,200" },
    { id: "showmax-all", name: "Showmax All Access", amount: 5400, package_code: "showmax-all", item_code: "showmax-all", short_name: "Showmax All Access - ₦5,400" },
  ],
};

// 4. PAY CABLE
export const clubkonnectPayCable = onCall({ cors: true, secrets: ALL_PIN_SECRETS }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError(
      "unauthenticated",
      "Authentication required to perform cable TV payment.",
    );
  }
  const { cableTV, packageCode, smartCardNo, phone, pin, useCashback = false, idempotencyKey = null } =
    request.data || {};
  if (!cableTV || !packageCode || !smartCardNo) {
    throw new HttpsError(
      "invalid-argument",
      "CableTV, package code, and smartcard number are required.",
    );
  }

  await verifyUserPinCore(uid, pin);

  const userId = getClubKonnectUserId();
  const apiKey = getClubKonnectApiKey();
  const cableInfo = normalizeClubKonnectCableCode(cableTV);
  const pkgCodeStr = String(packageCode).trim();

  // Authoritative server-side package price & wholesale discount lookup (NEVER trust client amount)
  let verifiedFaceAmount = 0;
  let actualPackageCost = null;
  let verifiedPackageName = pkgCodeStr;
  const provKey = cableInfo.tvKey.toUpperCase();
  const safePkgId = String(pkgCodeStr).replace(/[\/\\\s#?\[\]]+/g, "_");
  try {
    const pkgSnap = await db
      .collection("cable_package_pricing")
      .doc(`${provKey}_${safePkgId}`)
      .get();
    if (pkgSnap.exists) {
      const pkgData = pkgSnap.data() || {};
      if (pkgData.isActive === false) {
        throw new HttpsError(
          "failed-precondition",
          "This Cable TV package is currently disabled by administrator.",
        );
      }
      const adminOverride = Number(pkgData.customDisplayPrice || 0);
      const storedFace = Number(pkgData.faceAmount || pkgData.amount || 0);
      const storedCost = Number(pkgData.costPrice || 0);
      if (adminOverride > 0) verifiedFaceAmount = adminOverride;
      else if (storedFace > 0) verifiedFaceAmount = storedFace;
      if (storedCost > 0) actualPackageCost = storedCost;
      if (pkgData.packageName) verifiedPackageName = pkgData.packageName;
    } else {
      const pkgRes = await fetch(
        `https://www.nellobytesystems.com/APICableTVPackagesV2.asp?UserID=${encodeURIComponent(userId)}`,
      );
      const pkgJson = await pkgRes.json();
      const tvObj = pkgJson?.TV_ID || pkgJson?.CABLETV || {};
      const list = tvObj?.[cableInfo.tvKey]?.[0]?.PRODUCT || tvObj?.[cableInfo.tvKey]?.[0]?.PACKAGE || [];
      const matched = list.find(
        (p) => String(p.PACKAGE_ID || p.PACKAGE_CODE || "").trim() === pkgCodeStr,
      );
      if (matched) {
        const liveAmt = Number(matched.PACKAGE_AMOUNT || matched.amount || 0);
        const liveCost = Number(matched.PRODUCT_DISCOUNT_AMOUNT || 0);
        if (liveAmt > 0) verifiedFaceAmount = liveAmt;
        if (liveCost > 0) actualPackageCost = liveCost;
        if (matched.PACKAGE_NAME) verifiedPackageName = matched.PACKAGE_NAME;
      }
    }
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    logger.warn("⚠️ Cable package lookup failed:", err.message);
  }

  if (!verifiedFaceAmount || verifiedFaceAmount <= 0) {
    const serverFallbackList = FALLBACK_CABLE_PACKAGES[provKey] || [];
    const fallbackMatch = serverFallbackList.find(
      (p) => p.package_code === pkgCodeStr || p.id === pkgCodeStr,
    );
    if (fallbackMatch && Number(fallbackMatch.amount || 0) > 0) {
      verifiedFaceAmount = Number(fallbackMatch.amount);
      verifiedPackageName = fallbackMatch.name || verifiedPackageName;
    }
  }

  if (!verifiedFaceAmount || verifiedFaceAmount <= 0) {
    throw new HttpsError(
      "failed-precondition",
      "Unable to verify official Cable TV package price. Please refresh packages and try again.",
    );
  }

  return await executeClubKonnectPurchase({
    uid,
    category: "Cable",
    provider: cableInfo.label,
    faceAmountNaira: verifiedFaceAmount,
    actualProviderCostNaira: actualPackageCost,
    useCashback: Boolean(useCashback),
    idempotencyKey,
    buildUrl: (requestId) =>
      `https://www.nellobytesystems.com/APICableTVV1.asp?UserID=${encodeURIComponent(userId)}&APIKey=${encodeURIComponent(apiKey)}&CableTV=${encodeURIComponent(cableInfo.code)}&Package=${encodeURIComponent(pkgCodeStr)}&SmartCardNo=${encodeURIComponent(String(smartCardNo).trim())}&PhoneNo=${encodeURIComponent(String(phone || "").trim())}&RequestID=${encodeURIComponent(requestId)}`,
    txBaseFields: {
      title: `${cableInfo.label} Subscription`,
      narration: `Cable Payment (${cableInfo.label})`,
      cableTV: cableInfo.label,
      cableCode: cableInfo.code,
      packageCode: pkgCodeStr,
      packageName: verifiedPackageName,
      smartCardNo,
      customerId: smartCardNo,
    },
    serviceSubcollection: "cable",
    buildServiceSubdoc: () => ({
      cableTV: cableInfo.label,
      cableCode: cableInfo.code,
      packageCode: pkgCodeStr,
      packageName: verifiedPackageName,
      smartCardNo,
      amount: verifiedFaceAmount,
    }),
    defaultFailureMsg: "Cable TV payment failed",
  });
});

// 5. FETCH CABLE PACKAGES (Reads from Admin-Governed Materialized Catalog)
export const clubkonnectFetchCablePackages = onCall(
  { cors: true },
  async (request) => {
    const { provider, forceSync = false } = request.data || {};
    const provUpper = String(provider || "DSTV")
      .toUpperCase()
      .trim();

    const key =
      provUpper === "02" || provUpper.includes("GOTV")
        ? "GOTV"
        : provUpper === "03" ||
          provUpper.includes("STARTIMES") ||
          provUpper.includes("STARTIME")
          ? "STARTIMES"
          : provUpper === "04" || provUpper.includes("SHOWMAX")
            ? "SHOWMAX"
            : "DSTV";

    try {
      const catalog = await ensureFreshBillCatalogCore({ forceSync: Boolean(forceSync) });
      const packages = catalog?.cablePackagesByProvider?.[key];
      if (Array.isArray(packages) && packages.length > 0) {
        return { status: "success", data: packages, catalog };
      }
    } catch (err) {
      logger.error("Error reading cable packages from materialized catalog:", err);
    }

    const fallback = FALLBACK_CABLE_PACKAGES[key] || FALLBACK_CABLE_PACKAGES.GOTV;
    return { status: "success", data: fallback };
  },
);

// ============================================================================
// DYNAMIC DATA PLAN PRICING ENGINE & ADMIN MANAGED CATALOG MODULE
// ============================================================================

export const DEFAULT_PRICING_CONFIG = DEFAULT_DATA_PRICING_CONFIG;

export const parsePlanValidity = (productName) => {
  const name = String(productName || "").toLowerCase();
  const matchDays = name.match(/(\d+)\s*(?:day|days|day\(s\)|d)\b/i);
  if (matchDays)
    return `${matchDays[1]} ${Number(matchDays[1]) === 1 ? "Day" : "Days"}`;
  const matchWeeks = name.match(/(\d+)\s*(?:week|weeks|wk|wks)\b/i);
  if (matchWeeks) return `${Number(matchWeeks[1]) * 7} Days`;
  const matchMonths = name.match(/(\d+)\s*(?:month|months|mo|mos)\b/i);
  if (matchMonths) return `${Number(matchMonths[1]) * 30} Days`;
  if (
    name.includes("daily") ||
    name.includes("24hr") ||
    name.includes("24 hour") ||
    name.includes("1day")
  )
    return "1 Day";
  if (
    name.includes("weekly") ||
    name.includes("1week") ||
    name.includes("7day")
  )
    return "7 Days";
  if (
    name.includes("fortnight") ||
    name.includes("2week") ||
    name.includes("14day")
  )
    return "14 Days";
  if (
    name.includes("monthly") ||
    name.includes("30day") ||
    name.includes("1month") ||
    name.includes("sme")
  )
    return "30 Days";
  return "30 Days";
};

export function calculatePlanPricing(
  costPrice,
  network,
  competitorPrice = null,
  customDisplayPrice = null,
  overrideMode = "AUTOMATIC",
  config = DEFAULT_PRICING_CONFIG,
) {
  return calculateDataPlanPricing(
    costPrice,
    network,
    competitorPrice,
    customDisplayPrice,
    overrideMode,
    config,
  );
}

export async function getPricingConfigCore() {
  try {
    const docSnap = await db.collection("system_settings").doc("pricing_config").get();
    if (docSnap.exists) {
      const data = docSnap.data() || {};
      return normalizeDataPricingConfig(data);
    }
  } catch (err) {
    logger.error("Error reading pricing_config:", err);
  }
  return DEFAULT_PRICING_CONFIG;
}

export const DEFAULT_CLUBKONNECT_SYNC_INTERVAL_HOURS = 3;
export const CLUBKONNECT_SYNC_INTERVAL_MS =
  DEFAULT_CLUBKONNECT_SYNC_INTERVAL_HOURS * 60 * 60 * 1000;

let inFlightCatalogSyncPromise = null;

function sanitizeCatalogDocSegment(value) {
  return String(value || "").trim().replace(/[\/\\\s#?\[\]]+/g, "_");
}

function normalizeDataNetKey(network) {
  const netUpper = String(network || "MTN").toUpperCase();
  if (netUpper.includes("GLO")) return "GLO";
  if (netUpper.includes("AIRTEL")) return "AIRTEL";
  if (netUpper.includes("9MOB") || netUpper.includes("ETISALAT") || netUpper.includes("T2")) {
    return "9MOBILE";
  }
  return "MTN";
}

function normalizeCableProvKey(provider) {
  const provUpper = String(provider || "DSTV").toUpperCase().trim();
  if (provUpper === "02" || provUpper.includes("GOTV")) return "GOTV";
  if (provUpper === "03" || provUpper.includes("STARTIMES") || provUpper.includes("STARTIME")) {
    return "STARTIMES";
  }
  if (provUpper === "04" || provUpper.includes("SHOWMAX")) return "SHOWMAX";
  return "DSTV";
}

async function commitFirestoreWritesInChunks(targetDb, ops = []) {
  const CHUNK_SIZE = 420;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = targetDb.batch();
    for (const op of chunk) {
      batch.set(op.ref, op.data, op.options || { merge: true });
    }
    await batch.commit();
  }
}

function buildDefaultElectricityDiscosList(metadataDiscos = null) {
  const metaMap = new Map();
  if (Array.isArray(metadataDiscos)) {
    for (const item of metadataDiscos) {
      if (item?.code) metaMap.set(String(item.code).padStart(2, "0"), item);
    }
  }
  return Object.values(CLUBKONNECT_DISCO_MAP).map((d) => {
    const meta = metaMap.get(d.code) || {};
    return {
      id: d.code,
      code: d.code,
      name: d.label,
      minAmount: Number(meta.minAmount || 1000),
      maxAmount: Number(meta.maxAmount || 500000),
      commissionRate:
        typeof meta.commissionRate === "number" && meta.commissionRate > 0
          ? meta.commissionRate
          : 0.005,
    };
  });
}

export async function syncClubKonnectDataPlansCore() {
  const userId = getClubKonnectUserId();
  const res = await fetch(
    `https://www.nellobytesystems.com/APIDatabundlePlansV2.asp?UserID=${encodeURIComponent(userId)}`,
  );
  const data = await res.json();
  const mobileNetworkObj = data?.MOBILE_NETWORK || {};
  const isoNow = new Date().toISOString();
  const serverNow = admin.firestore.FieldValue.serverTimestamp();

  const networkMappings = [
    { key: "MTN", rawObj: mobileNetworkObj.MTN },
    { key: "GLO", rawObj: mobileNetworkObj.Glo },
    { key: "AIRTEL", rawObj: mobileNetworkObj.Airtel },
    {
      key: "9MOBILE",
      rawObj: mobileNetworkObj.m_9mobile || mobileNetworkObj["9mobile"],
    },
  ];

  const writeOps = [];
  const liveIdsByNet = new Map();

  for (const net of networkMappings) {
    const rawPlans = net.rawObj?.[0]?.PRODUCT || [];
    const seenIds = new Set();
    for (const p of rawPlans) {
      const planId = String(p.PRODUCT_ID || p.PRODUCT_CODE || "").trim();
      if (!planId) continue;
      const planName = String(p.PRODUCT_NAME || planId).trim();
      const rawCost = Number(p.PRODUCT_AMOUNT || 0);
      const roundedCost = Math.round(rawCost * 100) / 100;
      const docId = `${net.key}_${sanitizeCatalogDocSegment(planId)}`;
      seenIds.add(docId);

      writeOps.push({
        ref: db.collection("data_plan_pricing").doc(docId),
        data: {
          planId,
          network: net.key,
          planName,
          costPrice: roundedCost,
          validity_period: parsePlanValidity(planName),
          upstreamAvailable: true,
          lastSeenInClubKonnectAtIso: isoNow,
          updatedAt: serverNow,
        },
        options: { merge: true },
      });
    }
    if (seenIds.size > 0) {
      liveIdsByNet.set(net.key, seenIds);
    }
  }

  // Soft-mark stale data plans that ClubKonnect removed upstream without deleting Admin notes/overrides
  if (liveIdsByNet.size > 0) {
    const existingSnap = await db.collection("data_plan_pricing").get();
    existingSnap.forEach((doc) => {
      const docData = doc.data() || {};
      const netKey = normalizeDataNetKey(docData.network || doc.id.split("_")[0]);
      const liveSet = liveIdsByNet.get(netKey);
      if (liveSet && !liveSet.has(doc.id) && docData.upstreamAvailable !== false) {
        writeOps.push({
          ref: doc.ref,
          data: { upstreamAvailable: false, updatedAt: serverNow },
          options: { merge: true },
        });
      }
    });
  }

  const syncedCount = writeOps.filter((op) => op.data.upstreamAvailable === true).length;
  writeOps.push({
    ref: db.collection("system_settings").doc("pricing_config"),
    data: {
      lastSyncedAt: serverNow,
      lastSyncedAtIso: isoNow,
      syncIntervalHours: DEFAULT_CLUBKONNECT_SYNC_INTERVAL_HOURS,
    },
    options: { merge: true },
  });

  await commitFirestoreWritesInChunks(db, writeOps);
  return syncedCount;
}

export async function syncClubKonnectCablePackagesCore() {
  const userId = getClubKonnectUserId();
  const isoNow = new Date().toISOString();
  const serverNow = admin.firestore.FieldValue.serverTimestamp();
  const writeOps = [];
  const liveIdsByProv = new Map();

  let tvObj = {};
  try {
    const res = await fetch(
      `https://www.nellobytesystems.com/APICableTVPackagesV2.asp?UserID=${encodeURIComponent(userId)}`,
    );
    const json = await res.json();
    tvObj = json?.TV_ID || json?.CABLETV || {};
  } catch (err) {
    logger.warn("⚠️ ClubKonnect Cable packages sync failed; preserving catalog:", err.message);
  }

  const provMappings = [
    { key: "DSTV", code: "dstv", tvKey: "DStv" },
    { key: "GOTV", code: "gotv", tvKey: "GOtv" },
    { key: "STARTIMES", code: "startimes", tvKey: "Startimes" },
    { key: "SHOWMAX", code: "showmax", tvKey: "Showmax" },
  ];

  for (const prov of provMappings) {
    const rawPackages =
      tvObj?.[prov.tvKey]?.[0]?.PRODUCT || tvObj?.[prov.tvKey]?.[0]?.PACKAGE || [];
    const seenIds = new Set();

    for (const p of rawPackages) {
      const packageId = String(p.PACKAGE_ID || p.PACKAGE_CODE || p.package_code || "").trim();
      if (!packageId) continue;
      const packageName = String(p.PACKAGE_NAME || p.name || "Package").trim();
      const faceAmount = Math.round(Number(p.PACKAGE_AMOUNT || p.amount || 0) * 100) / 100;
      const rawCost = Number(p.PRODUCT_DISCOUNT_AMOUNT || 0);
      const costPrice =
        rawCost > 0 ? Math.round(rawCost * 100) / 100 : faceAmount;
      const commissionAmount =
        faceAmount > costPrice
          ? Math.round((faceAmount - costPrice) * 100) / 100
          : 0;
      const docId = `${prov.key}_${sanitizeCatalogDocSegment(packageId)}`;
      seenIds.add(docId);

      writeOps.push({
        ref: db.collection("cable_package_pricing").doc(docId),
        data: {
          packageId,
          provider: prov.key,
          providerCode: prov.code,
          packageName,
          faceAmount,
          costPrice,
          commissionAmount,
          minAmount: Number(p.MINAMOUNT || 100),
          maxAmount: Number(p.MAXAMOUNT || 200000),
          upstreamAvailable: true,
          lastSeenInClubKonnectAtIso: isoNow,
          updatedAt: serverNow,
        },
        options: { merge: true },
      });
    }

    if (seenIds.size > 0) {
      liveIdsByProv.set(prov.key, seenIds);
    }
  }

  // Ensure missing providers fall back only if cable_package_pricing has zero docs for that provider
  const existingCableSnap = await db.collection("cable_package_pricing").get();
  const existingByProv = new Set();
  existingCableSnap.forEach((doc) => {
    const d = doc.data() || {};
    const provKey = normalizeCableProvKey(d.provider || doc.id.split("_")[0]);
    existingByProv.add(provKey);
    const liveSet = liveIdsByProv.get(provKey);
    if (liveSet && !liveSet.has(doc.id) && d.upstreamAvailable !== false) {
      writeOps.push({
        ref: doc.ref,
        data: { upstreamAvailable: false, updatedAt: serverNow },
        options: { merge: true },
      });
    }
  });

  for (const prov of provMappings) {
    if (!liveIdsByProv.has(prov.key) && !existingByProv.has(prov.key)) {
      const fallbacks = FALLBACK_CABLE_PACKAGES[prov.key] || [];
      for (const fb of fallbacks) {
        const docId = `${prov.key}_${sanitizeCatalogDocSegment(fb.package_code || fb.id)}`;
        writeOps.push({
          ref: db.collection("cable_package_pricing").doc(docId),
          data: {
            packageId: fb.package_code || fb.id,
            provider: prov.key,
            providerCode: prov.code,
            packageName: fb.name,
            faceAmount: Number(fb.amount || 0),
            costPrice: Math.round(Number(fb.amount || 0) * 0.99 * 100) / 100,
            commissionAmount: Math.round(Number(fb.amount || 0) * 0.01 * 100) / 100,
            upstreamAvailable: true,
            seededFromFallback: true,
            lastSeenInClubKonnectAtIso: isoNow,
            updatedAt: serverNow,
          },
          options: { merge: true },
        });
      }
    }
  }

  const syncedCount = writeOps.filter((op) => op.data.upstreamAvailable === true).length;
  await commitFirestoreWritesInChunks(db, writeOps);
  return syncedCount;
}

export async function syncClubKonnectProviderRatesCore() {
  const userId = getClubKonnectUserId();
  const isoNow = new Date().toISOString();
  const serverNow = admin.firestore.FieldValue.serverTimestamp();

  const [discoFetchRes, airtimeFetchRes] = await Promise.allSettled([
    fetch(`https://www.nellobytesystems.com/APIElectricityDiscosV1.asp?UserID=${encodeURIComponent(userId)}`).then((r) => r.json()),
    fetch(`https://www.nellobytesystems.com/APIAirtimeNetworkV2.asp?UserID=${encodeURIComponent(userId)}`).then((r) => r.json()),
  ]);

  const parsedDiscos = [];
  if (discoFetchRes.status === "fulfilled" && discoFetchRes.value?.ELECTRIC_COMPANY) {
    const companyGroups = Object.values(discoFetchRes.value.ELECTRIC_COMPANY);
    for (const group of companyGroups) {
      const entry = Array.isArray(group) ? group[0] : group;
      if (!entry?.ID) continue;
      const code = String(entry.ID).padStart(2, "0");
      const mapEntry = CLUBKONNECT_DISCO_MAP[code];
      const prepaidProd = Array.isArray(entry.PRODUCT)
        ? entry.PRODUCT.find((p) => String(p.PRODUCT_TYPE || "").toLowerCase() === "prepaid") || entry.PRODUCT[0]
        : null;
      const discountFactor = Number(prepaidProd?.PRODUCT_DISCOUNT_AMOUNT || 0);
      const commissionRate =
        discountFactor > 0 && discountFactor < 1
          ? Math.round((1 - discountFactor) * 10000) / 10000
          : 0.005;
      parsedDiscos.push({
        id: code,
        code,
        name: mapEntry?.label || String(entry.NAME || code).trim(),
        minAmount: Number(prepaidProd?.MINAMOUNT || 1000),
        maxAmount: Number(prepaidProd?.MAXAMOUNT || 500000),
        commissionRate,
      });
    }
  }

  const airtimeNetworks = {};
  if (airtimeFetchRes.status === "fulfilled" && airtimeFetchRes.value?.MOBILE_NETWORK) {
    const rawMobile = airtimeFetchRes.value.MOBILE_NETWORK;
    const entries = Array.isArray(rawMobile)
      ? rawMobile
      : Object.values(rawMobile).flatMap((v) => (Array.isArray(v) ? v : [v]));
    for (const item of entries) {
      const rawName = String(item?.NETWORK_NAME || "").toLowerCase();
      let key = null;
      if (rawName.includes("mtn")) key = "mtn";
      else if (rawName.includes("airtel")) key = "airtel";
      else if (rawName.includes("glo")) key = "glo";
      else if (rawName.includes("9mob") || rawName.includes("t2") || rawName.includes("etisalat")) {
        key = "9mobile";
      }
      if (!key) continue;
      const discountFactor = Number(item.DISCOUNT_AMOUNT || 0);
      const commissionRate =
        discountFactor > 0 && discountFactor < 1
          ? Math.round((1 - discountFactor) * 10000) / 10000
          : 0.03;
      airtimeNetworks[key] = {
        networkId: String(item.NETWORK_ID || ""),
        name: item.NETWORK_NAME || key.toUpperCase(),
        commissionRate,
        minAmount: Number(item.MINAMOUNT || 50),
        maxAmount: Number(item.MAXAMOUNT || 200000),
      };
    }
  }

  const electricityDiscos = buildDefaultElectricityDiscosList(parsedDiscos);
  const metadata = {
    electricityDiscos,
    airtimeNetworks,
    lastSyncedAtIso: isoNow,
    updatedAt: serverNow,
  };

  await db
    .collection("system_settings")
    .doc("bill_provider_metadata")
    .set(metadata, { merge: true });

  return metadata;
}

export async function rebuildMaterializedBillCatalogCore({ targetDb = db } = {}) {
  const [dataCfgSnap, billCfgSnap, metaSnap, dataPlansSnap, cablePkgsSnap] =
    await Promise.all([
      targetDb.collection("system_settings").doc("pricing_config").get(),
      targetDb.collection("system_settings").doc("bill_pricing_config").get(),
      targetDb.collection("system_settings").doc("bill_provider_metadata").get(),
      targetDb.collection("data_plan_pricing").get(),
      targetDb.collection("cable_package_pricing").get(),
    ]);

  const rawDataCfg = dataCfgSnap.exists ? dataCfgSnap.data() || {} : {};
  const dataConfig = {
    ...DEFAULT_PRICING_CONFIG,
    ...rawDataCfg,
    networks: {
      ...DEFAULT_PRICING_CONFIG.networks,
      ...(rawDataCfg.networks || {}),
    },
  };

  const billConfig = mergeBillPricingConfig(billCfgSnap.exists ? billCfgSnap.data() : {});
  const liveProviderMetadata = metaSnap.exists ? metaSnap.data() || {} : {};

  // Overlay live ClubKonnect fallback airtime rates if present without mutating Admin cashback rules
  if (liveProviderMetadata.airtimeNetworks && typeof liveProviderMetadata.airtimeNetworks === "object") {
    const updatedFallbacks = { ...(billConfig.airtime?.fallbackCommissionRates || {}) };
    for (const [netKey, info] of Object.entries(liveProviderMetadata.airtimeNetworks)) {
      if (typeof info?.commissionRate === "number" && info.commissionRate > 0) {
        updatedFallbacks[netKey] = info.commissionRate;
      }
    }
    billConfig.airtime = {
      ...billConfig.airtime,
      fallbackCommissionRates: updatedFallbacks,
    };
  }

  const dataPlansByNetwork = { MTN: [], GLO: [], AIRTEL: [], "9MOBILE": [] };
  dataPlansSnap.forEach((doc) => {
    const p = doc.data() || {};
    if (p.isActive === false || p.upstreamAvailable === false) return;
    const netKey = normalizeDataNetKey(p.network || doc.id.split("_")[0]);
    const pricingResult = calculatePlanPricing(
      p.costPrice,
      netKey,
      p.competitorPrice,
      p.customDisplayPrice,
      p.overrideMode,
      dataConfig,
    );
    const planId = p.planId || doc.id.replace(`${netKey}_`, "");
    dataPlansByNetwork[netKey].push({
      id: planId,
      planName: p.planName || planId,
      network: netKey,
      biller_name: `${netKey} ${p.planName || planId}`,
      amount: pricingResult.displayPrice,
      costPrice: pricingResult.costPrice,
      cashbackAmount: pricingResult.cashbackAmount,
      isHero: pricingResult.isHero,
      item_code: planId,
      validity_period: p.validity_period || parsePlanValidity(p.planName),
      validity: p.validity_period || parsePlanValidity(p.planName),
      overrideMode: p.overrideMode || "AUTOMATIC",
    });
  });

  for (const key of Object.keys(dataPlansByNetwork)) {
    dataPlansByNetwork[key].sort((a, b) => Number(a.amount || 0) - Number(b.amount || 0));
  }

  const cablePackagesByProvider = { DSTV: [], GOTV: [], STARTIMES: [], SHOWMAX: [] };
  cablePkgsSnap.forEach((doc) => {
    const p = doc.data() || {};
    if (p.isActive === false || p.upstreamAvailable === false) return;
    const provKey = normalizeCableProvKey(p.provider || doc.id.split("_")[0]);
    const customAmt = Number(p.customDisplayPrice || 0);
    const faceAmt = customAmt > 0 ? customAmt : Number(p.faceAmount || p.amount || 0);
    const costPrice = Number(p.costPrice || faceAmt);
    const pkgId = p.packageId || doc.id.replace(`${provKey}_`, "");
    const name = String(p.packageName || p.name || pkgId).trim();
    const alreadyHasPrice = /(?:₦|NGN|Naira|\bN\s?\d[\d,]*)/i.test(name);
    const pricing = computeBillPricingAndEarnings({
      category: "cable",
      provider: provKey,
      faceAmountNaira: faceAmt,
      actualProviderCostNaira: costPrice,
      config: billConfig,
    });
    cablePackagesByProvider[provKey].push({
      id: pkgId,
      docId: doc.id,
      name,
      short_name: alreadyHasPrice ? name : `${name} - ₦${faceAmt.toLocaleString()}`,
      amount: faceAmt,
      costPrice,
      feeCharged: pricing.feeCharged,
      cashbackAmount: pricing.cashbackGiven,
      package_code: pkgId,
      item_code: pkgId,
      provider: provKey,
    });
  });

  for (const key of Object.keys(cablePackagesByProvider)) {
    cablePackagesByProvider[key].sort((a, b) => Number(a.amount || 0) - Number(b.amount || 0));
  }

  const electricityDiscos = buildDefaultElectricityDiscosList(
    liveProviderMetadata.electricityDiscos,
  );
  const lastSyncedAtIso =
    dataConfig.lastSyncedAtIso ||
    liveProviderMetadata.lastSyncedAtIso ||
    new Date().toISOString();

  const snapshot = {
    catalogVersion: Date.now(),
    lastSyncedAtIso,
    rebuiltAtIso: new Date().toISOString(),
    syncIntervalHours: DEFAULT_CLUBKONNECT_SYNC_INTERVAL_HOURS,
    dataPlansByNetwork,
    cablePackagesByProvider,
    electricityDiscos,
    billPricingConfig: billConfig,
    dataPricingConfig: {
      networks: dataConfig.networks,
      undercutSpreadMin: dataConfig.undercutSpreadMin,
      undercutDiscount: dataConfig.undercutDiscount,
      largePlanThreshold: dataConfig.largePlanThreshold,
      heroCashbackRate: dataConfig.heroCashbackRate,
    },
    liveProviderMetadata: {
      airtimeNetworks: liveProviderMetadata.airtimeNetworks || {},
      lastSyncedAtIso,
    },
  };

  await targetDb.collection("system_cache").doc("bill_catalog_v1").set(snapshot);
  return snapshot;
}

export async function syncAllClubKonnectCatalogsCore() {
  if (inFlightCatalogSyncPromise) {
    return await inFlightCatalogSyncPromise;
  }

  inFlightCatalogSyncPromise = (async () => {
    const [syncedDataPlans, syncedCablePackages, providerMetadata] = await Promise.all([
      syncClubKonnectDataPlansCore(),
      syncClubKonnectCablePackagesCore(),
      syncClubKonnectProviderRatesCore(),
    ]);

    const catalog = await rebuildMaterializedBillCatalogCore();
    return {
      syncedDataPlans,
      syncedCablePackages,
      syncedElectricityDiscos: providerMetadata?.electricityDiscos?.length || 12,
      catalogVersion: catalog.catalogVersion,
      lastSyncedAtIso: catalog.lastSyncedAtIso,
      catalog,
    };
  })();

  try {
    return await inFlightCatalogSyncPromise;
  } finally {
    inFlightCatalogSyncPromise = null;
  }
}

export async function ensureFreshBillCatalogCore({
  maxAgeMs = CLUBKONNECT_SYNC_INTERVAL_MS,
  forceSync = false,
} = {}) {
  if (forceSync) {
    const syncRes = await syncAllClubKonnectCatalogsCore();
    return syncRes.catalog;
  }

  const cacheSnap = await db.collection("system_cache").doc("bill_catalog_v1").get();
  if (cacheSnap.exists) {
    const cached = cacheSnap.data() || {};
    const hasDataPlans = Array.isArray(cached.dataPlansByNetwork?.MTN) && cached.dataPlansByNetwork.MTN.length > 0;
    const hasCable = Array.isArray(cached.cablePackagesByProvider?.DSTV) && cached.cablePackagesByProvider.DSTV.length > 0;
    const syncedAtMs = cached.lastSyncedAtIso ? Date.parse(cached.lastSyncedAtIso) : 0;
    const isFresh = Number.isFinite(syncedAtMs) && Date.now() - syncedAtMs <= maxAgeMs;
    if (hasDataPlans && hasCable && isFresh) {
      return cached;
    }
  }

  logger.info(
    `🔄 Materialized bill catalog missing or older than ${DEFAULT_CLUBKONNECT_SYNC_INTERVAL_HOURS}h; syncing all ClubKonnect catalogs...`,
  );
  const syncRes = await syncAllClubKonnectCatalogsCore();
  return syncRes.catalog;
}

export async function seedPricingFromExcelCore() {
  const configRef = db.collection("system_settings").doc("pricing_config");
  await configRef.set(
    {
      ...DEFAULT_PRICING_CONFIG,
      syncIntervalHours: DEFAULT_CLUBKONNECT_SYNC_INTERVAL_HOURS,
      seededAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  const syncedCount = await syncClubKonnectDataPlansCore();

  const excelCompetitorPrices = [
    { docId: "MTN_22", competitorPrice: 500 },  // 650MB Awoof
    { docId: "MTN_27", competitorPrice: 1200 }, // 2.44GB Direct Data
    { docId: "MTN_30", competitorPrice: 2500 }, // 5.10GB Direct Data
    { docId: "MTN_31", competitorPrice: 3000 }, // 6.5GB Direct Data
    { docId: "MTN_33", competitorPrice: 10000 },// 24.3GB Direct Data
    { docId: "MTN_35", competitorPrice: 15000 },// 39GB Direct Data
  ];

  const batch = db.batch();
  for (const item of excelCompetitorPrices) {
    const docRef = db.collection("data_plan_pricing").doc(item.docId);
    batch.set(docRef, { competitorPrice: item.competitorPrice }, { merge: true });
  }
  await batch.commit();

  await syncClubKonnectCablePackagesCore();
  await syncClubKonnectProviderRatesCore();
  await rebuildMaterializedBillCatalogCore();

  return syncedCount;
}

const verifyAdmin = createVerifyAdmin({ db, HttpsError });

let _adminService = null;
function getAdminService() {
  if (!_adminService) {
    _adminService = createAdminService({
      db,
      auth: admin.auth(),
      HttpsError,
      getResendClient,
      getResendFromAddress,
      getPaywakaLogoAttachment,
      logger,
    });
  }
  return _adminService;
}

// 6. FETCH DATA PLANS (Admin-Governed Materialized Catalog Reader in <30ms)
export const clubkonnectFetchDataPlans = onCall(
  { cors: true },
  async (request) => {
    const { network, forceSync = false, checkFreshnessOnly = false } = request.data || {};
    const netKey = normalizeDataNetKey(network || "MTN");

    try {
      const catalog = await ensureFreshBillCatalogCore({ forceSync: Boolean(forceSync) });
      const formattedPlans = catalog?.dataPlansByNetwork?.[netKey] || [];

      if (checkFreshnessOnly) {
        return { status: "success", data: formattedPlans, catalog };
      }
      if (formattedPlans.length > 0) {
        return { status: "success", data: formattedPlans, catalog };
      }
    } catch (error) {
      logger.error("Error fetching dynamic data plans from materialized catalog:", error);
    }

    return { status: "error", message: "Failed to fetch data plans" };
  },
);

// ADMIN CALLABLES & EXPORTS
export const adminSyncClubKonnect = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "pricing:write");
  const summary = await syncAllClubKonnectCatalogsCore();
  return {
    status: "success",
    syncedDataPlans: summary.syncedDataPlans,
    syncedCablePackages: summary.syncedCablePackages,
    syncedElectricityDiscos: summary.syncedElectricityDiscos,
    catalogVersion: summary.catalogVersion,
    lastSyncedAtIso: summary.lastSyncedAtIso,
    message: `Synced ${summary.syncedDataPlans} data plans, ${summary.syncedCablePackages} cable packages & ${summary.syncedElectricityDiscos} electricity discos from ClubKonnect.`,
  };
});

export const adminGetPricingConfig = onCall({ cors: true }, async (request) => {
  console.log("📥 [adminGetPricingConfig] Invocation by UID:", request.auth?.uid || "unauthenticated");
  try {
    await verifyAdmin(request);
    const config = await getPricingConfigCore();
    const [plansSnap, cableSnap, billMetaSnap, catalogSnap, billConfig] = await Promise.all([
      db.collection("data_plan_pricing").get(),
      db.collection("cable_package_pricing").get(),
      db.collection("system_settings").doc("bill_provider_metadata").get(),
      db.collection("system_cache").doc("bill_catalog_v1").get(),
      getCashbackService().getBillPricingConfigCore(true),
    ]);
    const plans = [];
    const flaggedPlans = [];

    plansSnap.forEach((doc) => {
      const data = doc.data() || {};
      const fallbackFields = [];
      const fallbackReasons = [];

      if (
        data.costPrice === undefined ||
        data.costPrice === null ||
        data.costPrice === "" ||
        isNaN(Number(data.costPrice)) ||
        Number(data.costPrice) <= 0
      ) {
        fallbackFields.push("costPrice");
        fallbackReasons.push(
          data.costPrice === undefined || data.costPrice === null
            ? "costPrice is missing (fallback default: 0)"
            : `costPrice is invalid '${data.costPrice}' (fallback default: 0)`
        );
      }

      if (!data.network || typeof data.network !== "string") {
        fallbackFields.push("network");
        fallbackReasons.push("network is missing (fallback default: 'MTN')");
      }

      if (!data.validity_period && !data.validity) {
        fallbackFields.push("validity");
        fallbackReasons.push("validity is missing (fallback default: '30 Days')");
      }

      if (!data.planName || typeof data.planName !== "string" || !data.planName.trim()) {
        fallbackFields.push("planName");
        fallbackReasons.push(`planName is missing (fallback default: '${doc.id}')`);
      }

      if (data.isActive === undefined || data.isActive === null) {
        fallbackFields.push("isActive");
        fallbackReasons.push("isActive is missing (fallback default: true)");
      }

      if (!data.overrideMode) {
        fallbackFields.push("overrideMode");
        fallbackReasons.push("overrideMode is missing (fallback default: 'AUTOMATIC')");
      }

      const netUpper = String(data.network || "MTN").toUpperCase();
      const netKey = netUpper.includes("GLO")
        ? "GLO"
        : netUpper.includes("AIRTEL")
          ? "AIRTEL"
          : netUpper.includes("9MOB") || netUpper.includes("ETISALAT")
            ? "9MOBILE"
            : "MTN";

      if (!config?.networks?.[netKey]) {
        fallbackFields.push("networkConfig");
        fallbackReasons.push(`network config missing for '${netKey}' (fallback to DEFAULT_PRICING_CONFIG)`);
      }

      const fallbackApplied = fallbackFields.length > 0;

      if (fallbackApplied) {
        flaggedPlans.push({
          id: doc.id,
          planName: data.planName || doc.id,
          network: data.network || "UNKNOWN",
          fallbackFields,
          fallbackReasons,
        });
        logger.warn(`⚠️ [adminGetPricingConfig] Plan ${doc.id} required fallback defaults:`, {
          planId: doc.id,
          fallbackFields,
          fallbackReasons,
        });
        console.warn(`⚠️ [adminGetPricingConfig] Plan ${doc.id} fallback needed: ${fallbackReasons.join("; ")}`);
      }

      const validityVal = data.validity_period || data.validity || "30 Days";
      const pricingResult = calculatePlanPricing(
        data.costPrice,
        data.network,
        data.competitorPrice,
        data.customDisplayPrice,
        data.overrideMode,
        config,
      );

      plans.push({
        id: doc.id,
        planName: data.planName || doc.id,
        ...data,
        validity_period: validityVal,
        validity: validityVal,
        isActive: data.isActive !== undefined ? data.isActive : true,
        isHero: pricingResult.isHero,
        overrideMode: data.overrideMode || "AUTOMATIC",
        fallbackApplied,
        fallbackFields,
        fallbackReasons,
        ...pricingResult,
      });
    });

    if (flaggedPlans.length > 0) {
      logger.warn(
        `🚨 [adminGetPricingConfig] VISIBILITY WARNING: ${flaggedPlans.length}/${plansSnap.size} plans required fallback defaults. Upstream sync may have dropped fields. Flagged plan IDs: ${flaggedPlans.map((p) => `${p.id} [${p.fallbackFields.join(",")}]`).join("; ")}`
      );
      console.warn(
        `🚨 [adminGetPricingConfig] VISIBILITY WARNING: ${flaggedPlans.length} plans required fallback defaults.`
      );
    } else {
      console.log(`✅ [adminGetPricingConfig] All ${plans.length} plans loaded cleanly without fallbacks.`);
    }

    const cablePackages = [];
    cableSnap.forEach((doc) => {
      const p = doc.data() || {};
      const provKey = normalizeCableProvKey(p.provider || doc.id.split("_")[0]);
      const customDisplayPrice =
        p.customDisplayPrice !== undefined && p.customDisplayPrice !== null && p.customDisplayPrice !== ""
          ? Number(p.customDisplayPrice)
          : null;
      const faceAmount = Number(p.faceAmount || p.amount || 0);
      const displayPrice =
        customDisplayPrice && customDisplayPrice > 0 ? customDisplayPrice : faceAmount;
      const costPrice = Number(p.costPrice || displayPrice);
      const pricing = computeBillPricingAndEarnings({
        category: "cable",
        provider: provKey,
        faceAmountNaira: displayPrice,
        actualProviderCostNaira: costPrice,
        config: billConfig,
      });

      cablePackages.push({
        id: doc.id,
        packageId: p.packageId || doc.id.replace(`${provKey}_`, ""),
        provider: provKey,
        providerCode: p.providerCode || provKey.toLowerCase(),
        packageName: p.packageName || p.name || doc.id,
        faceAmount,
        customDisplayPrice,
        displayPrice,
        costPrice,
        commissionAmount: Math.round((displayPrice - costPrice) * 100) / 100,
        cashbackAmount: pricing.cashbackGiven,
        feeCharged: pricing.feeCharged,
        profit: pricing.netEarning,
        isActive: p.isActive !== false,
        upstreamAvailable: p.upstreamAvailable !== false,
        lastSeenInClubKonnectAtIso: p.lastSeenInClubKonnectAtIso || null,
      });
    });
    cablePackages.sort((a, b) => Number(a.displayPrice || 0) - Number(b.displayPrice || 0));

    const liveProviderMetadata = billMetaSnap.exists ? billMetaSnap.data() || {} : {};
    const catalogData = catalogSnap.exists ? catalogSnap.data() || {} : {};
    const lastSyncedAtIso =
      catalogData.lastSyncedAtIso ||
      config.lastSyncedAtIso ||
      liveProviderMetadata.lastSyncedAtIso ||
      null;

    console.log(`✅ [adminGetPricingConfig] Returning ${plans.length} data plans & ${cablePackages.length} cable packages.`);
    return {
      status: "success",
      config,
      plans,
      cablePackages,
      liveProviderMetadata,
      lastSyncedAtIso,
      catalogVersion: catalogData.catalogVersion || null,
      syncIntervalHours: DEFAULT_CLUBKONNECT_SYNC_INTERVAL_HOURS,
      flaggedCount: flaggedPlans.length,
      hasFallbackPlans: flaggedPlans.length > 0,
      flaggedPlansSummary: flaggedPlans.map((p) => ({
        id: p.id,
        fallbackFields: p.fallbackFields,
        fallbackReasons: p.fallbackReasons,
      })),
    };
  } catch (err) {
    console.error("❌ [adminGetPricingConfig] CRITICAL ERROR:", err);
    logger.error("adminGetPricingConfig error:", err);
    if (err instanceof HttpsError) throw err;
    throw new HttpsError("internal", err.message || "Failed to fetch pricing config");
  }
});

export const adminUpdatePricingConfig = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "pricing:write");
  const { networks, undercutSpreadMin, undercutDiscount, largePlanThreshold, heroCashbackRate } =
    request.data || {};
  const updateData = {
    cashbackModel: DATA_CASHBACK_MODEL_VERSION,
  };
  if (networks && typeof networks === "object") {
    const sanitizedNetworks = {};
    for (const key of ["MTN", "GLO", "AIRTEL", "9MOBILE"]) {
      if (networks[key] && typeof networks[key] === "object") {
        const defNet = DEFAULT_PRICING_CONFIG.networks[key];
        const marginRate = Number(networks[key].marginRate);
        sanitizedNetworks[key] = {
          marginRate: Number.isFinite(marginRate) ? Math.max(0, marginRate) : defNet.marginRate,
          cashbackRate: clampDataProfitCashbackRate(
            networks[key].cashbackRate,
            DEFAULT_DATA_PROFIT_CASHBACK_RATE,
          ),
        };
      }
    }
    if (Object.keys(sanitizedNetworks).length > 0) {
      updateData.networks = sanitizedNetworks;
    }
  }
  if (undercutSpreadMin !== undefined) updateData.undercutSpreadMin = Number(undercutSpreadMin);
  if (undercutDiscount !== undefined) updateData.undercutDiscount = Number(undercutDiscount);
  if (largePlanThreshold !== undefined) updateData.largePlanThreshold = Number(largePlanThreshold);
  if (heroCashbackRate !== undefined) {
    updateData.heroCashbackRate = clampDataProfitCashbackRate(
      heroCashbackRate,
      DEFAULT_DATA_PROFIT_CASHBACK_RATE,
    );
  }
  updateData.updatedAt = admin.firestore.FieldValue.serverTimestamp();

  await db.collection("system_settings").doc("pricing_config").set(updateData, { merge: true });
  const catalog = await rebuildMaterializedBillCatalogCore();
  return {
    status: "success",
    catalogVersion: catalog.catalogVersion,
    message: "Pricing configuration updated & live catalog rebuilt.",
  };
});

export const adminUpdatePlanPrice = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "pricing:write");
  const { docId, competitorPrice, customDisplayPrice, overrideMode, isActive } = request.data || {};
  if (!docId) throw new HttpsError("invalid-argument", "Plan docId is required.");

  const updateData = {};
  if (competitorPrice !== undefined)
    updateData.competitorPrice = competitorPrice === "" || competitorPrice === null ? null : Number(competitorPrice);
  if (customDisplayPrice !== undefined)
    updateData.customDisplayPrice = customDisplayPrice === "" || customDisplayPrice === null ? null : Number(customDisplayPrice);
  if (overrideMode) updateData.overrideMode = overrideMode;
  if (isActive !== undefined) updateData.isActive = Boolean(isActive);
  updateData.updatedAt = admin.firestore.FieldValue.serverTimestamp();

  await db.collection("data_plan_pricing").doc(docId).set(updateData, { merge: true });
  const catalog = await rebuildMaterializedBillCatalogCore();
  return {
    status: "success",
    catalogVersion: catalog.catalogVersion,
    message: "Plan price updated & live catalog rebuilt.",
  };
});

export const adminUpdateCablePackagePrice = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "pricing:write");
  const { docId, customDisplayPrice, isActive } = request.data || {};
  if (!docId) throw new HttpsError("invalid-argument", "Cable package docId is required.");

  const updateData = {};
  if (customDisplayPrice !== undefined) {
    updateData.customDisplayPrice =
      customDisplayPrice === "" || customDisplayPrice === null
        ? null
        : Number(customDisplayPrice);
  }
  if (isActive !== undefined) {
    updateData.isActive = Boolean(isActive);
  }
  updateData.updatedAt = admin.firestore.FieldValue.serverTimestamp();

  await db.collection("cable_package_pricing").doc(docId).set(updateData, { merge: true });
  const catalog = await rebuildMaterializedBillCatalogCore();
  return {
    status: "success",
    catalogVersion: catalog.catalogVersion,
    message: "Cable package updated & live catalog rebuilt.",
  };
});

export const adminSeedPricingFromExcel = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "pricing:write");
  const count = await seedPricingFromExcelCore();
  return { status: "success", message: `Seeded pricing logic and ${count} plan initial configurations.` };
});

// ============================================================================
// CASHBACK VAULT, BILL PRICING RULES, CLUBKONNECT CALLBACK & ADMIN LEDGER
// ============================================================================

export const getBillPricingConfig = onCall({ cors: true }, async () => {
  const config = await getCashbackService().getBillPricingConfigCore();
  return { status: "success", config };
});

export const transferCashbackToWallet = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (request) => {
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
    const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
    if (!uid) {
      throw new HttpsError("unauthenticated", "Authentication required to transfer cashback.");
    }
    const { amount, pin } = request.data || {};
    return await getCashbackService().transferCashbackToWalletCore({
      uid,
      requestedAmountNaira: amount ?? null,
      pin,
    });
  },
);

export const verifyPendingClubKonnectOrder = onCall({ cors: true }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator ? "dev_user_123" : null);
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const { requestId, tx_ref, orderId } = request.data || {};
  const targetRef = String(requestId || tx_ref || "").trim();
  const cleanOrderId = String(orderId || "").trim();
  if (!targetRef && !cleanOrderId) {
    throw new HttpsError("invalid-argument", "Transaction reference or OrderID is required.");
  }

  let txSnap = targetRef
    ? await db.collection("Transactions").doc(targetRef).get()
    : null;
  if ((!txSnap || !txSnap.exists) && cleanOrderId) {
    const q = await db
      .collection("Transactions")
      .where("orderId", "==", cleanOrderId)
      .limit(1)
      .get();
    if (!q.empty) txSnap = q.docs[0];
  }
  if (!txSnap || !txSnap.exists) {
    return { status: "not_found", message: "Transaction not found for verification." };
  }
  const txOwner = txSnap.data()?.uid || txSnap.data()?.userId || "";
  if (txOwner && txOwner !== uid && !isEmulator) {
    await verifyAdmin(request);
  }

  return await getCashbackService().reconcileClubKonnectOrderCore({
    requestId: targetRef,
    orderId: cleanOrderId,
  });
});

export const sweepPendingClubKonnectOrders = onSchedule(
  {
    schedule: "every 10 minutes",
    timeZone: "Africa/Lagos",
  },
  async () => {
    const pendingStatuses = [
      "PENDING_PROVIDER_CALLBACK",
      "PENDING",
      "NETWORK_TIMEOUT_PENDING_REQUERY",
    ];
    const snap = await db
      .collection("admin_pending_clubkonnect_orders")
      .where("status", "in", pendingStatuses)
      .limit(50)
      .get();

    if (snap.empty) {
      return { checked: 0, settled: 0, refunded: 0, stillPending: 0, escalated: 0 };
    }

    const nowMs = Date.now();
    const minAgeMs = 5 * 60 * 1000;
    const maxAgeMs = 24 * 60 * 60 * 1000;
    let settled = 0;
    let refunded = 0;
    let stillPending = 0;
    let escalated = 0;

    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      const requestId = String(data.requestId || data.tx_ref || docSnap.id).trim();
      const orderId = String(data.orderId || "").trim();
      const createdMs = data.createdAt?.toMillis
        ? data.createdAt.toMillis()
        : data.created_at
          ? Date.parse(data.created_at)
          : 0;

      if (createdMs && nowMs - createdMs < minAgeMs) {
        continue;
      }

      if (createdMs && nowMs - createdMs > maxAgeMs) {
        await db.collection("manual_review_queue").doc(requestId).set(
          {
            requestId,
            orderId: orderId || null,
            uid: data.uid || null,
            category: data.category || null,
            provider: data.provider || null,
            faceAmount: data.faceAmount || 0,
            reason: "PENDING_CLUBKONNECT_EXCEEDED_24H",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        await docSnap.ref.set(
          {
            status: "MANUAL_REVIEW_REQUIRED",
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        escalated++;
        continue;
      }

      try {
        const res = await getCashbackService().reconcileClubKonnectOrderCore({
          requestId,
          orderId,
        });
        if (res?.status === "completed") settled++;
        else if (res?.status === "failed" || res?.status === "reversed") refunded++;
        else stillPending++;
      } catch (err) {
        logger.error(`❌ [Pending Order Sweeper] Error reconciling ${requestId}:`, err?.message || err);
      }
    }

    logger.info(
      `🧹 [Pending ClubKonnect Sweeper]: total=${snap.size}, settled=${settled}, refunded=${refunded}, stillPending=${stillPending}, escalated=${escalated}`,
    );
    return { checked: snap.size, settled, refunded, stillPending, escalated };
  },
);

export const clubkonnectCallback = onRequest({ cors: true }, async (req, res) => {
  const params = { ...(req.query || {}), ...(req.body || {}) };
  const requestId = String(params.requestid || params.RequestID || params.tx_ref || "").trim();
  const orderId = String(params.orderid || params.OrderID || params.order_id || "").trim();
  logger.info(
    `📩 [ClubKonnect Callback Received]: requestId=${requestId}, orderId=${orderId}`,
    params,
  );
  if (!requestId && !orderId) {
    return res.status(400).send("Missing requestid or orderid");
  }
  try {
    const result = await getCashbackService().reconcileClubKonnectOrderCore({
      requestId,
      orderId,
    });
    return res.status(200).json(result);
  } catch (err) {
    logger.error("❌ [ClubKonnect Callback Error]:", err);
    return res.status(200).json({ status: "error", message: err.message });
  }
});

export const adminGetDashboardData = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "dashboard:read");
  return await getCashbackService().adminGetDashboardDataCore();
});

export const adminGetBillPricingConfig = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "pricing:read");
  const config = await getCashbackService().getBillPricingConfigCore(true);
  return { status: "success", config };
});

export const adminUpdateBillPricingConfig = onCall({ cors: true }, async (request) => {
  const adminUid = await verifyAdmin(request, "pricing:write");
  const updates = request.data || {};
  const result = await getCashbackService().adminUpdateBillPricingConfigCore({
    adminUid,
    updates,
  });
  await rebuildMaterializedBillCatalogCore();
  return result;
});

export const scheduledClubKonnectSync = onSchedule("every 3 hours", async (event) => {
  logger.info("⏰ Executing scheduled 3-hour ClubKonnect full bill catalog sync...");
  try {
    const summary = await syncAllClubKonnectCatalogsCore();
    logger.info(
      `✅ Scheduled 3h sync complete! Data: ${summary.syncedDataPlans}, Cable: ${summary.syncedCablePackages}, Discos: ${summary.syncedElectricityDiscos}, Version: ${summary.catalogVersion}.`,
    );
  } catch (err) {
    logger.error("❌ Scheduled ClubKonnect sync failed:", err);
  }
});

// EXPORT CALLABLE ALIASES
export const buyAirtime = clubkonnectBuyAirtime;
export const buyData = clubkonnectBuyData;
export const payElectricity = clubkonnectPayElectricity;
export const payCable = clubkonnectPayCable;
export const fetchDataPlans = clubkonnectFetchDataPlans;
export const fetchCablePackages = clubkonnectFetchCablePackages;

// 6. END-OF-DAY NET SUBACCOUNT SETTLEMENT BATCH ENGINE
export async function executeSubaccountSettlementBatch() {
  const now = admin.firestore.FieldValue.serverTimestamp();
  const isoNow = new Date().toISOString();
  const dateKey = getLagosDateParts(new Date()).dateKey;
  const runId = `RUN_${dateKey}_${crypto.randomBytes(4).toString("hex")}`;
  const merchantId = getFlutterwaveMerchantId();
  const runLockRef = db.collection("settlement_runs").doc(dateKey);

  // Acquire atomic distributed lock for this Africa/Lagos settlement date
  const lockAcquired = await db.runTransaction(async (tx) => {
    const lockSnap = await tx.get(runLockRef);
    const lockData = lockSnap.exists ? lockSnap.data() || {} : {};
    if (lockData.status === "IN_PROGRESS") {
      const startedMs = lockData.startedAt?.toMillis ? lockData.startedAt.toMillis() : 0;
      if (startedMs && Date.now() - startedMs < 15 * 60 * 1000) {
        return false;
      }
    }
    tx.set(
      runLockRef,
      {
        dateKey,
        runId,
        status: "IN_PROGRESS",
        startedAt: now,
        updatedAt: now,
      },
      { merge: true },
    );
    return true;
  });

  if (!lockAcquired) {
    logger.warn(`🔒 Settlement batch already IN_PROGRESS for ${dateKey}; skipping duplicate trigger.`);
    return {
      status: "locked",
      message: `Settlement run for ${dateKey} is already in progress.`,
      settledCount: 0,
      totalAmount: 0,
    };
  }

  let totalSettledAmount = 0;
  let settledSubaccountsCount = 0;

  try {
    logger.info(
      `🚀 Starting Nightly Subaccount Settlement Batch for ${dateKey} (${runId})...`,
    );

    const pendingSnap = await db
      .collection("admin_pending_settlements")
      .where("status", "==", "PENDING_SWEEP")
      .get();

    if (pendingSnap.empty) {
      logger.info("ℹ️ No pending subaccount settlements found to sweep tonight.");
      await runLockRef.set(
        { status: "COMPLETED", settledCount: 0, totalSettledAmount: 0, completedAt: now, updatedAt: now },
        { merge: true },
      );
      return {
        status: "success",
        message: "No pending settlements to process",
        settledCount: 0,
        totalAmount: 0,
      };
    }

    // Atomically claim PENDING_SWEEP docs -> SWEEPING before calling Flutterwave
    const claimedDocs = [];
    for (const d of pendingSnap.docs) {
      const claimed = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(d.ref);
        if (!fresh.exists || fresh.data()?.status !== "PENDING_SWEEP") {
          return null;
        }
        tx.update(d.ref, {
          status: "SWEEPING",
          sweepRunId: runId,
          updatedAt: now,
        });
        return { id: d.id, data: fresh.data() };
      });
      if (claimed) claimedDocs.push(claimed);
    }

    if (claimedDocs.length === 0) {
      await runLockRef.set(
        { status: "COMPLETED", settledCount: 0, totalSettledAmount: 0, completedAt: now, updatedAt: now },
        { merge: true },
      );
      return {
        status: "success",
        message: "No claimable pending settlements remained",
        settledCount: 0,
        totalAmount: 0,
      };
    }

    // Group claimed debits by user accountReference
    const grouped = {};
    claimedDocs.forEach(({ id, data }) => {
      const ref = data.accountReference || data.uid;
      if (!grouped[ref]) {
        grouped[ref] = {
          accountReference: data.accountReference || "",
          accountNumber: data.accountNumber || "",
          bankCode: data.bankCode || "035",
          bankName: data.bankName || "Wema Bank PLC",
          barter_id: data.barter_id || "",
          uid: data.uid,
          userEmail: data.userEmail || "",
          totalAmount: 0,
          docIds: [],
        };
      }
      grouped[ref].totalAmount += Number(data.amount || 0);
      grouped[ref].docIds.push(id);
    });

    const batchLogRef = db
      .collection("admin_daily_sweep_batches")
      .doc(`BATCH_${dateKey}_${runId}`);

    for (const [, group] of Object.entries(grouped)) {
      const docDigest = crypto
        .createHash("sha256")
        .update(`${dateKey}:${group.uid}:${group.docIds.slice().sort().join(",")}`)
        .digest("hex")
        .slice(0, 12);
      const sweepRef = `PWKSWEEP${dateKey.replace(/-/g, "")}${docDigest}`;
      let sweepSuccess = false;
      let flwResponse = null;

      if (!group.accountReference) {
        logger.error(
          `❌ Nightly batch sweep skipped/failed for user ${group.uid}: Missing PSA accountReference`,
        );
        sweepSuccess = false;
        flwResponse = { error: "Missing user PSA accountReference" };
      } else {
        // Live Flutterwave debit_subaccount call (v3) with deterministic reference
        try {
          const flwSecKey =
            process.env.FLW_MSECRET_KEY || process.env.FLW_SECRET_KEY;
          const res = await fetch("https://api.flutterwave.com/v3/transfers", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${flwSecKey}`,
              "Content-Type": "application/json",
              accept: "application/json",
            },
            body: JSON.stringify({
              account_bank: "flutterwave",
              account_number: merchantId,
              amount: group.totalAmount,
              currency: "NGN",
              debit_currency: "NGN",
              debit_subaccount: group.accountReference, // Sweeps directly from customer's PSA
              narration: `PayWaka Daily Net Bill Settlement - ${group.userEmail}`,
              reference: sweepRef,
            }),
          });
          flwResponse = await res.json();
          sweepSuccess =
            flwResponse?.status === "success" ||
            flwResponse?.status === "NEW" ||
            flwResponse?.status === "PENDING";
        } catch (err) {
          logger.error(
            `❌ Flutterwave sweep transfer failed for ${group.accountReference}:`,
            err,
          );
          sweepSuccess = false;
          flwResponse = { error: err.message };
        }
      }

      // Update the claimed settlements in Firestore
      const batch = db.batch();
      group.docIds.forEach((docId) => {
        const docRef = db.collection("admin_pending_settlements").doc(docId);
        batch.update(docRef, {
          status: sweepSuccess ? "SETTLED_SUCCESSFULLY" : "SWEEP_FAILED",
          sweepRef,
          sweepRunId: runId,
          sweepResponse: flwResponse,
          settledAt: now,
          settled_at: isoNow,
        });
      });
      await batch.commit();

      if (sweepSuccess) {
        totalSettledAmount += group.totalAmount;
        settledSubaccountsCount++;
      }
    }

    await batchLogRef.set({
      dateKey,
      runId,
      totalSettledAmount,
      settledSubaccountsCount,
      totalItems: claimedDocs.length,
      merchantId,
      createdAt: now,
      created_at: isoNow,
    });

    await runLockRef.set(
      {
        status: "COMPLETED",
        settledCount: settledSubaccountsCount,
        totalSettledAmount,
        completedAt: now,
        updatedAt: now,
      },
      { merge: true },
    );

    logger.info(
      `✅ Daily Subaccount Settlement Batch Finished. Total: ₦${totalSettledAmount} across ${settledSubaccountsCount} subaccounts.`,
    );
    return {
      status: "success",
      settledCount: settledSubaccountsCount,
      totalAmount: totalSettledAmount,
    };
  } catch (batchErr) {
    await runLockRef
      .set(
        {
          status: "FAILED",
          error: batchErr?.message || String(batchErr),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      )
      .catch(() => { });
    throw batchErr;
  }
}

// 7. SCHEDULED DAILY SWEEP CRON (23:59 Daily Lagos Time)
export const nightlyConsolidatedSubaccountSweep = onSchedule(
  {
    schedule: "59 23 * * *",
    timeZone: "Africa/Lagos",
  },
  async () => {
    return await executeSubaccountSettlementBatch();
  },
);

// 8. ADMIN ONCALL TRIGGER FOR IMMEDIATE SWEEP RECONCILIATION
export const adminTriggerDailySettlement = onCall(
  { cors: true },
  async (request) => {
    await verifyAdmin(request, "settlement:run");
    return await executeSubaccountSettlementBatch();
  },
);

// =========================================================================
// MEAL REWARDS & COUPON SYSTEM (PHASE 4: CUSTOMER VOUCHER ISSUANCE)
// =========================================================================

const DEMO_OFFERS_CATALOG = {
  "coupon-demo-jollof": {
    offerId: "coupon-demo-jollof",
    campaignId: "camp-demo-jollof",
    vendorId: "paywaka-demo-foods",
    vendorName: "PayWaka Demo Foods",
    title: "₦500 Meal Discount Voucher",
    pointsCost: 100,
    discountNaira: 500,
    minSpendNaira: 2500,
    status: "active",
  },
  "coupon-demo-pizza": {
    offerId: "coupon-demo-pizza",
    campaignId: "camp-demo-pizza",
    vendorId: "demo-woodfire-pizza",
    vendorName: "Demo Woodfire Pizza",
    title: "₦1,000 Woodfire Discount",
    pointsCost: 200,
    discountNaira: 1000,
    minSpendNaira: 5000,
    status: "active",
  },
  "coupon-demo-burger": {
    offerId: "coupon-demo-burger",
    campaignId: "camp-demo-burger",
    vendorId: "test-kitchen-lagos",
    vendorName: "Test Kitchen Lagos",
    title: "₦750 Gourmet Burger Voucher",
    pointsCost: 150,
    discountNaira: 750,
    minSpendNaira: 3800,
    status: "active",
  },
  "coupon-demo-pastry": {
    offerId: "coupon-demo-pastry",
    campaignId: "camp-demo-pastry",
    vendorId: "artisan-bakehouse-demo",
    vendorName: "Artisan Bakehouse Demo",
    title: "₦400 Pastry & Coffee Voucher",
    pointsCost: 80,
    discountNaira: 400,
    minSpendNaira: 2000,
    status: "active",
  },
  "coupon-demo-suya": {
    offerId: "coupon-demo-suya",
    campaignId: "camp-demo-suya",
    vendorId: "demo-grill-hub",
    vendorName: "Demo Grill Hub",
    title: "₦600 Suya Feast Voucher",
    pointsCost: 120,
    discountNaira: 600,
    minSpendNaira: 3000,
    status: "active",
  },
};

/**
 * Authoritative Server-Side Voucher Issuance Engine
 * Enforces all Phase 3 & Phase 4 invariants:
 * - Caller authentication
 * - 4-digit PayWaka Transaction PIN security & temporary lockout checks
 * - users/{uid}.points is sole authoritative spendable balance (atomic decrement)
 * - Dedicated negative ledger entry users/{uid}/points/spend_pts_{idempotencyKey}
 * - 48h server expiration window
 * - Active voucher restriction (max 1 active unexpired voucher per offer)
 * - Lifetime claim limit (max 2 claims per offer)
 * - Campaign budget NOT consumed at issuance (budget reserved for Phase 5 vendor redemption)
 * - Idempotency by claimRequestId / idempotencyKey
 */
export async function redeemMealCouponCore({ uid, couponId, pin, idempotencyKey, overrideNow = null }) {
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required to redeem meal coupon.");
  }
  if (!couponId || typeof couponId !== "string") {
    throw new HttpsError("invalid-argument", "Valid couponId is required.");
  }

  // 1. Verify 4-digit Transaction PIN via existing security engine
  await verifyUserPinCore(uid, pin);

  const safeIdempotencyKey =
    idempotencyKey && typeof idempotencyKey === "string" && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : `claim_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  const nowMs = overrideNow ? overrideNow.getTime() : Date.now();
  const nowDate = new Date(nowMs);
  const expiresAt = new Date(nowMs + 48 * 3600 * 1000); // 48h from server issuance

  const userRef = db.collection("users").doc(uid);

  // 2. Resolve Campaign Reference BEFORE entering transaction to prevent query locks
  let campaignRef = db.collection("meal_campaigns").doc(couponId);
  let resolvedCampSnap = await campaignRef.get();
  let catalogFallback = null;

  if (!resolvedCampSnap.exists) {
    const qSnap = await db.collection("meal_campaigns").where("offerId", "==", couponId).limit(1).get();
    if (!qSnap.empty) {
      resolvedCampSnap = qSnap.docs[0];
      campaignRef = resolvedCampSnap.ref;
    } else {
      const couponRef = db.collection("meal_coupons").doc(couponId);
      const couponSnap = await couponRef.get();
      if (couponSnap.exists) {
        resolvedCampSnap = couponSnap;
        campaignRef = couponRef;
      } else if (process.env.FUNCTIONS_EMULATOR === "true" && DEMO_OFFERS_CATALOG[couponId]) {
        catalogFallback = DEMO_OFFERS_CATALOG[couponId];
      }
    }
  }

  if (!resolvedCampSnap.exists && !catalogFallback) {
    throw new HttpsError("not-found", "Meal campaign or coupon offer not found.");
  }

  const result = await db.runTransaction(async (t) => {
    // 2. Fetch Campaign definition by direct document reference inside transaction
    let campaignDoc = resolvedCampSnap.exists ? await t.get(campaignRef) : null;
    let campaignData = campaignDoc && campaignDoc.exists ? campaignDoc.data() : catalogFallback;

    if (!campaignData) {
      throw new HttpsError("not-found", "Meal campaign or coupon offer not found.");
    }

    const campaignId = campaignDoc?.exists ? campaignDoc.id : campaignData.campaignId || couponId;
    const offerId = campaignData.offerId || couponId;

    // Authoritative In-Transaction Quarantine Check
    const quarantineRef = db.collection("quarantined_meal_campaigns").doc(campaignId);
    const quarantineDoc = await t.get(quarantineRef);
    if (quarantineDoc.exists) {
      throw new HttpsError(
        "failed-precondition",
        "This meal offer is quarantined and unavailable for customer claims."
      );
    }

    // Public Projection Reference (must be read before writes)
    const publicOfferRef = db.collection("public_meal_offers").doc(campaignId);
    const publicOfferDoc = await t.get(publicOfferRef);

    // Require campaign with migrationStatus === "ready" before normal processing
    if (campaignDoc?.exists) {
      if (campaignData.migrationStatus !== "ready") {
        throw new HttpsError(
          "failed-precondition",
          `This meal offer is not ready for customer claims (migration status: ${campaignData.migrationStatus || "unmigrated"}).`
        );
      }
    }

    if (campaignData.status !== "active") {
      if (campaignData.status === "paused") {
        throw new HttpsError("failed-precondition", "This meal offer is currently paused for new claims.");
      }
      if (campaignData.status === "ended") {
        throw new HttpsError("failed-precondition", "This meal offer has concluded.");
      }
      if (campaignData.status === "emergency_halt") {
        throw new HttpsError("failed-precondition", "This meal offer is temporarily halted by administration.");
      }
      throw new HttpsError("failed-precondition", "This meal offer is currently inactive or concluded.");
    }

    const pointsCost = Number(campaignData.pointsCost || 100);
    const discountNaira = Number(campaignData.discountNaira || campaignData.discountAmount || 500);
    const minSpendNaira = Number(campaignData.minSpendNaira || campaignData.minSpend || 2500);
    const vendorId = campaignData.vendorId || "paywaka-demo-foods";
    const vendorName = campaignData.vendorName || "PayWaka Partner Food";

    // Read vendor profile inside transaction (all reads before writes) to resolve authoritative logo
    const vendorProfileSnap = await t.get(db.collection("meal_vendors").doc(vendorId));
    const vendorProfileData = vendorProfileSnap.exists ? vendorProfileSnap.data() || {} : {};
    const resolvedVendorLogoUrl = campaignData.vendorLogoUrl || vendorProfileData.logoUrl || null;
    const resolvedVendorLogoEmoji = campaignData.vendorLogoEmoji || vendorProfileData.logoEmoji || "🍗";

    // Commercial Terms Invariant: minSpendNaira >= discountNaira
    if (minSpendNaira < discountNaira) {
      throw new HttpsError(
        "failed-precondition",
        `Campaign configuration error: promotional discount (₦${discountNaira}) exceeds minimum spend requirement (₦${minSpendNaira}).`
      );
    }

    // Normal Available Capacity Calculation:
    // campaignBudgetNaira - (campaignSpentNaira + campaignReservedNaira) >= discountNaira
    const campaignBudget = Number(campaignData.campaignBudgetNaira || 100000);
    const campaignSpent = Number(campaignData.campaignSpentNaira || 0);
    const campaignReserved = Number(campaignData.campaignReservedNaira || 0);
    const availableCapacity = campaignBudget - (campaignSpent + campaignReserved);

    if (availableCapacity < discountNaira) {
      throw new HttpsError(
        "resource-exhausted",
        `Campaign promotional budget capacity exhausted. Available: ₦${Math.max(0, availableCapacity).toLocaleString()}, Required: ₦${discountNaira.toLocaleString()}.`
      );
    }

    // 3. Fetch User spendable balance
    const userDoc = await t.get(userRef);
    if (!userDoc.exists) {
      throw new HttpsError("not-found", "User account not found.");
    }
    const userData = userDoc.data() || {};
    assertAccountNotFrozen(userData);
    const currentPoints = Number(userData.points || 0);
    if (currentPoints < pointsCost) {
      throw new HttpsError(
        "failed-precondition",
        `Insufficient PayWaka Points. Required: ${pointsCost} pts, Available: ${currentPoints} pts.`
      );
    }

    // 4. Fetch User Meal Claim record for this specific offer
    const claimRef = db.collection("users").doc(uid).collection("mealClaims").doc(offerId);
    const claimDoc = await t.get(claimRef);
    const claimData = claimDoc.exists
      ? claimDoc.data()
      : { lifetimeClaimCount: 0, activeVoucherId: null, activeVoucherExpiresAt: null, claimHistory: {} };

    // 4a. Idempotency Check: if already processed for this idempotency key, return existing voucher
    if (claimData.claimHistory && claimData.claimHistory[safeIdempotencyKey]) {
      const existingVoucherId = claimData.claimHistory[safeIdempotencyKey].voucherId;
      const existingVoucherSnap = await t.get(db.collection("meal_vouchers").doc(existingVoucherId));
      if (existingVoucherSnap.exists) {
        const vData = existingVoucherSnap.data();
        return {
          success: true,
          voucher: {
            ...vData,
            expiresAt: vData.expiresAt?.toDate ? vData.expiresAt.toDate().toISOString() : vData.expiresAt,
          },
          idempotent: true,
          lifetimeClaimCount: claimData.lifetimeClaimCount,
          pointsRemaining: currentPoints,
          message: "Voucher already issued for this claim request.",
        };
      }
    }

    // 4b. Lifetime Claim Limit Check (max 2)
    if (Number(claimData.lifetimeClaimCount || 0) >= 2) {
      throw new HttpsError(
        "resource-exhausted",
        "Lifetime claim limit reached. You can claim this offer a maximum of 2 times."
      );
    }

    // 4c. Active Voucher Restriction (max 1 active unexpired voucher per offer)
    if (claimData.activeVoucherId) {
      const activeExpiresAtMs = claimData.activeVoucherExpiresAt?.toMillis
        ? claimData.activeVoucherExpiresAt.toMillis()
        : claimData.activeVoucherExpiresAt?.toDate
          ? claimData.activeVoucherExpiresAt.toDate().getTime()
          : claimData.activeVoucherExpiresAt
            ? new Date(claimData.activeVoucherExpiresAt).getTime()
            : 0;

      if (nowMs < activeExpiresAtMs) {
        const activeVoucherDoc = await t.get(db.collection("meal_vouchers").doc(claimData.activeVoucherId));
        if (activeVoucherDoc.exists) {
          const vData = activeVoucherDoc.data();
          if (vData.status === "active") {
            throw new HttpsError(
              "already-exists",
              "You already hold an active unredeemed voucher for this offer. You can only hold 1 active voucher per offer at a time."
            );
          }
        }
      }
    }

    // 5. Generate Voucher ID & Unique Codes
    const randomSuffix = Math.random().toString(36).substring(2, 6);
    const voucherId = `vch_${uid.slice(0, 5)}_${Date.now().toString(36)}_${randomSuffix}`;
    const codeOfferPart = offerId.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase() || "MEAL";
    const codeDigits = Math.floor(1000 + Math.random() * 9000);
    const voucherCode = `PWK-${codeOfferPart}-${codeDigits}`;
    const voucherPin = String(Math.floor(1000 + Math.random() * 9000)); // Distinct voucher PIN

    // 6. Deduct points from users/{uid}.points
    t.update(userRef, {
      points: admin.firestore.FieldValue.increment(-pointsCost),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // 7. Write Negative Ledger Entry users/{uid}/points/spend_pts_{idempotencyKey}
    const ledgerDocRef = db.collection("users").doc(uid).collection("points").doc(`spend_pts_${safeIdempotencyKey}`);
    t.set(ledgerDocRef, {
      type: "meal_voucher_spend",
      points: -pointsCost,
      direction: "debit",
      source: "meal_coupon",
      referenceId: safeIdempotencyKey,
      voucherId: voucherId,
      offerId: offerId,
      campaignId: campaignId,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // 8. Atomically reserve promotional budget capacity on the campaign
    if (!campaignDoc?.exists) {
      t.set(campaignRef, {
        id: campaignId,
        offerId: offerId,
        vendorId: vendorId,
        vendorName: vendorName,
        pointsCost: pointsCost,
        discountNaira: discountNaira,
        minSpendNaira: minSpendNaira,
        status: "active",
        migrationStatus: "ready",
        campaignBudgetNaira: campaignBudget,
        campaignSpentNaira: 0,
        campaignReservedNaira: discountNaira,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    } else {
      t.update(campaignRef, {
        campaignReservedNaira: admin.firestore.FieldValue.increment(discountNaira),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    // 9. Write Voucher Document in meal_vouchers/{voucherId}
    const voucherDocRef = db.collection("meal_vouchers").doc(voucherId);
    const voucherRecord = {
      id: voucherId,
      userId: uid,
      campaignId: campaignId,
      offerId: offerId,
      vendorId: vendorId,
      vendorName: vendorName,
      vendorLogoUrl: resolvedVendorLogoUrl,
      vendorLogoEmoji: resolvedVendorLogoEmoji,
      title: campaignData.title || `${vendorName} ₦${discountNaira} Meal Discount`,
      category: campaignData.category || "Local Delicacies",
      image: campaignData.image || null,
      discountNaira: discountNaira,
      minSpendNaira: minSpendNaira,
      pointsDeducted: pointsCost,
      voucherCode: voucherCode,
      voucherPin: voucherPin,
      status: "active",
      budgetReserved: true,
      reservedAmountNaira: discountNaira,
      isLegacyVoucher: false,
      migrationBatchId: null,
      issuedAt: admin.firestore.Timestamp.fromDate(nowDate),
      createdAt: admin.firestore.Timestamp.fromDate(nowDate),
      expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
      redeemedAt: null,
      redeemedByVendorStaffUid: null,
      redeemedVendorBranch: null,
      redemptionId: null,
    };
    t.set(voucherDocRef, voucherRecord);

    // 10. Update Meal Claim tracking doc in users/{uid}/mealClaims/{offerId}
    const newLifetimeCount = (Number(claimData.lifetimeClaimCount) || 0) + 1;
    const updatedHistory = { ...(claimData.claimHistory || {}) };
    updatedHistory[safeIdempotencyKey] = {
      voucherId: voucherId,
      claimedAt: admin.firestore.Timestamp.fromDate(nowDate),
    };

    t.set(
      claimRef,
      {
        offerId: offerId,
        campaignId: campaignId,
        userId: uid,
        lifetimeClaimCount: newLifetimeCount,
        activeVoucherId: voucherId,
        activeVoucherExpiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
        lastClaimedAt: admin.firestore.Timestamp.fromDate(nowDate),
        claimHistory: updatedHistory,
      },
      { merge: true }
    );

    // 11. Synchronize Public Meal Offer Projection Availability
    const newReservedTotal = campaignReserved + discountNaira;
    const remainingCapacityAfterClaim = campaignBudget - (campaignSpent + newReservedTotal);
    const isStillAvailable =
      campaignData.status === "active" &&
      campaignData.migrationStatus === "ready" &&
      remainingCapacityAfterClaim >= discountNaira;

    if (publicOfferDoc.exists) {
      t.update(publicOfferRef, {
        isAvailable: isStillAvailable,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } else {
      // Self-healing projection guard: NEVER recreate public projection for quarantined, unmigrated, or ineligible campaigns
      const isEligibleForProjection =
        !quarantineDoc.exists &&
        campaignData.migrationStatus === "ready" &&
        campaignData.status === "active" &&
        minSpendNaira >= discountNaira;

      if (isEligibleForProjection) {
        t.set(publicOfferRef, {
          id: campaignId,
          campaignId: campaignId,
          offerId: offerId,
          vendorId: vendorId,
          vendorName: vendorName,
          title: campaignData.title || `${vendorName} Meal Voucher`,
          pointsCost: pointsCost,
          discountNaira: discountNaira,
          minSpendNaira: minSpendNaira,
          isAvailable: isStillAvailable,
          status: campaignData.status,
          createdAt: campaignData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    // Note: Campaign budget is NOT consumed here. campaignSpentNaira remains unchanged!

    return {
      success: true,
      voucher: {
        id: voucherId,
        voucherCode: voucherCode,
        voucherPin: voucherPin,
        expiresAt: expiresAt.toISOString(),
        discountNaira: discountNaira,
        minSpendNaira: minSpendNaira,
        pointsDeducted: pointsCost,
        vendorId: vendorId,
        vendorName: vendorName,
        offerId: offerId,
        status: "active",
      },
      lifetimeClaimCount: newLifetimeCount,
      pointsRemaining: currentPoints - pointsCost,
    };
  });

  if (result?.success && !result?.idempotent && result?.voucher) {
    logger.info(`🎟️ Meal voucher ${result.voucher.id} (${result.voucher.voucherCode}) issued to user ${uid} for offer ${result.voucher.offerId} (-${result.voucher.pointsDeducted} pts).`);
  }

  return result;
}

export const redeemMealCoupon = onCall({ cors: true, secrets: ALL_PIN_SECRETS, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const uid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testUid : null);
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required to redeem meal coupon.");
  }
  const { couponId, pin, idempotencyKey } = request.data || {};
  return await redeemMealCouponCore({ uid, couponId, pin, idempotencyKey });
});

// =========================================================================
// MEAL REWARDS & COUPON SYSTEM (PHASE 5: MERCHANT TERMINAL & REDEMPTION)
// =========================================================================

/**
 * Configure / assign demo cashier role to an authenticated user for a fictional vendor.
 * Server-enforced demo authorization mechanism.
 * 
 * Security Controls:
 * - Strictly disabled outside the local emulator environment (FUNCTIONS_EMULATOR !== 'true').
 * - Caller must be authenticated.
 * - Regular customers cannot self-provision or elevate privileges.
 * - Non-admins cannot assign roles to other UIDs or assign universal 'paywaka-demo-all'.
 * - Cashiers can revoke their own active session (return to customer mode).
 * - Preserves existing unrelated Firebase Auth custom claims upon role change.
 */
export async function setDemoCashierRoleCore({
  uid,
  vendorId,
  branch,
  cashierName,
  vendorRole,
  callerUid,
  isCallerAdmin = false,
}) {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  if (!isEmulator) {
    throw new HttpsError(
      "failed-precondition",
      "Demo cashier provisioning is strictly disabled outside the local emulator environment."
    );
  }

  const effectiveCallerUid = callerUid || uid;
  if (!effectiveCallerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to configure cashier role.");
  }

  const targetUid = uid || effectiveCallerUid;

  // Verify caller administrative privileges
  let callerIsAdmin = Boolean(isCallerAdmin);
  if (!callerIsAdmin) {
    const callerSnap = await db.collection("users").doc(effectiveCallerUid).get();
    if (callerSnap.exists) {
      const cData = callerSnap.data() || {};
      callerIsAdmin = cData.role === "admin" || cData.isAdmin === true;
    }
  }

  const isSelf = targetUid === effectiveCallerUid;
  const isRevocation = vendorId === "customer_only" || vendorId === null || vendorId === "none";

  // Validate vendorRole if provided
  if (vendorRole !== undefined && vendorRole !== null && vendorRole !== "") {
    if (!["owner", "manager", "cashier"].includes(vendorRole)) {
      throw new HttpsError(
        "invalid-argument",
        "Invalid vendorRole: must be 'owner', 'manager', or 'cashier'."
      );
    }
  }

  // Safe default: if vendorRole is not specified, default to 'cashier' (least privilege)
  const safeVendorRole = vendorRole || "cashier";

  // Security Guard: Ordinary callers (even existing cashiers) can NEVER provision 'owner' or 'manager' roles
  if ((safeVendorRole === "owner" || safeVendorRole === "manager") && !callerIsAdmin) {
    throw new HttpsError(
      "permission-denied",
      "Unauthorized: System administrator authorization required to provision vendor owner or manager role."
    );
  }

  // Authorization policy enforcement
  if (!callerIsAdmin) {
    if (!isSelf) {
      throw new HttpsError(
        "permission-denied",
        "Unauthorized: Ordinary callers cannot assign or modify roles for another user."
      );
    }
    if (!isRevocation) {
      throw new HttpsError(
        "permission-denied",
        "Unauthorized: Regular customers cannot self-provision merchant cashier privileges. Administrator authorization required."
      );
    }
  }

  const targetRef = db.collection("users").doc(targetUid);
  const targetSnap = await targetRef.get();
  const targetData = targetSnap.exists ? targetSnap.data() || {} : {};
  const targetIsRealAdmin = targetData.role === "admin" || targetData.isAdmin === true;

  // Handle Role Revocation / Deactivation
  if (isRevocation) {
    const demoteData = {
      role: "user",
      vendorId: admin.firestore.FieldValue.delete(),
      vendorRole: admin.firestore.FieldValue.delete(),
      vendorBranch: admin.firestore.FieldValue.delete(),
      cashierName: admin.firestore.FieldValue.delete(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    if (targetSnap.exists) {
      await targetRef.update(demoteData);
    } else {
      await targetRef.set({ uid: targetUid, role: "user", updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }

    try {
      let existingClaims = {};
      try {
        const userRecord = await admin.auth().getUser(targetUid);
        existingClaims = userRecord.customClaims || {};
      } catch (e) { }

      const updatedClaims = {
        ...existingClaims,
        role: "user",
      };
      delete updatedClaims.vendorId;
      delete updatedClaims.vendorRole;
      delete updatedClaims.vendorBranch;
      delete updatedClaims.cashierName;

      // Security Guard: If target user is NOT a verified system administrator in Firestore,
      // strip any administrative claims so a revoked cashier cannot retain administrative privileges.
      if (!targetIsRealAdmin) {
        delete updatedClaims.admin;
        delete updatedClaims.isAdmin;
        delete updatedClaims.superAdmin;
      }

      await admin.auth().setCustomUserClaims(targetUid, updatedClaims);
    } catch (err) {
      logger.warn(`Could not clear custom claims for demo user ${targetUid}: ${err.message}`);
    }

    return {
      success: true,
      message: `Cashier privileges revoked for user ${targetUid}. User set to customer role.`,
      role: "user",
      vendorId: null,
      vendorRole: null,
    };
  }

  // Handle Cashier Role Provisioning / Assignment
  if (!vendorId || typeof vendorId !== "string" || !/^[a-zA-Z0-9_\-]{3,64}$/.test(vendorId.trim())) {
    throw new HttpsError(
      "invalid-argument",
      "Valid alphanumeric vendor ID (3-64 characters) is required for demo cashier role."
    );
  }

  const cleanVendorId = vendorId.trim();

  // Wildcard 'paywaka-demo-all' requires system administrator privilege
  if (cleanVendorId === "paywaka-demo-all" && !callerIsAdmin) {
    throw new HttpsError(
      "permission-denied",
      "Universal demo vendor access ('paywaka-demo-all') is reserved for system administrators."
    );
  }

  const roleData = {
    uid: targetUid,
    role: "vendor",
    vendorId: cleanVendorId,
    vendorRole: safeVendorRole,
    vendorBranch: branch || "Victoria Island • Lagos",
    cashierName: cashierName || "Demo Cashier",
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  if (!targetSnap.exists) {
    roleData.email = `${targetUid}@paywaka.demo`;
    roleData.createdAt = admin.firestore.FieldValue.serverTimestamp();
  }

  await targetRef.set(roleData, { merge: true });

  // Update Firebase Auth Custom Claims while PRESERVING unrelated claims
  try {
    let existingClaims = {};
    try {
      const userRecord = await admin.auth().getUser(targetUid);
      existingClaims = userRecord.customClaims || {};
    } catch (e) { }

    const updatedClaims = {
      ...existingClaims,
      role: "vendor",
      vendorId: cleanVendorId,
      vendorRole: safeVendorRole,
    };

    // Security Guard: Only users who are verified system administrators in Firestore
    // can retain administrative claims. Prevents privilege escalation through custom claims.
    if (!targetIsRealAdmin) {
      delete updatedClaims.admin;
      delete updatedClaims.isAdmin;
      delete updatedClaims.superAdmin;
    }

    await admin.auth().setCustomUserClaims(targetUid, updatedClaims);
  } catch (err) {
    logger.warn(`Could not set custom claims for demo cashier ${targetUid}: ${err.message}`);
  }

  return {
    success: true,
    message: `User ${targetUid} granted ${safeVendorRole} privileges for ${cleanVendorId}.`,
    role: "vendor",
    vendorId: cleanVendorId,
    vendorRole: safeVendorRole,
    vendorBranch: roleData.vendorBranch,
    cashierName: roleData.cashierName,
  };
}

/**
 * Authoritative Server-Side Vendor Authorization Helper.
 * Evaluates live Firestore user document for tenant isolation and role hierarchy.
 * Least privilege: missing or ambiguous vendorRole strictly defaults to 'cashier'.
 * 
 * Hierarchy:
 * - 'owner': highest vendor privilege (can perform owner, manager, cashier operations)
 * - 'manager': mid vendor privilege (can perform manager, cashier operations)
 * - 'cashier': operational privilege (can perform cashier redemption operations only)
 * 
 * Administrators (role === 'admin' || isAdmin === true) satisfy all checks.
 */
export async function verifyVendorAuthorizationCore({
  callerUid,
  targetVendorId,
  requiredRole = "cashier",
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required for vendor operation.");
  }
  if (!targetVendorId || typeof targetVendorId !== "string") {
    throw new HttpsError("invalid-argument", "Valid targetVendorId is required.");
  }

  const userSnap = await db.collection("users").doc(callerUid).get();
  if (!userSnap.exists) {
    throw new HttpsError("permission-denied", "User profile not found.");
  }

  const userData = userSnap.data() || {};
  const isAdmin = userData.role === "admin" || userData.isAdmin === true;
  if (isAdmin) {
    return {
      authorized: true,
      role: "admin",
      vendorId: targetVendorId,
      vendorRole: "owner",
      isAdmin: true,
    };
  }

  if (userData.role !== "vendor" || !userData.vendorId) {
    throw new HttpsError(
      "permission-denied",
      "Access denied: User does not hold an authorized vendor role."
    );
  }

  // Tenant Isolation: caller vendorId must match targetVendorId
  if (userData.vendorId !== targetVendorId) {
    throw new HttpsError(
      "permission-denied",
      "Access denied: Cross-vendor operation forbidden."
    );
  }

  // Safe Default: Any missing, null, or unrecognized vendorRole strictly resolves to 'cashier'
  const rawRole = userData.vendorRole;
  const effectiveVendorRole = (rawRole === "owner" || rawRole === "manager") ? rawRole : "cashier";

  const roleRanks = { cashier: 1, manager: 2, owner: 3 };
  const userRank = roleRanks[effectiveVendorRole] || 1;
  const requiredRank = roleRanks[requiredRole] || 1;

  if (userRank < requiredRank) {
    throw new HttpsError(
      "permission-denied",
      `Access denied: Operation requires '${requiredRole}' role (current: '${effectiveVendorRole}').`
    );
  }

  return {
    authorized: true,
    role: "vendor",
    vendorId: userData.vendorId,
    vendorRole: effectiveVendorRole,
    vendorBranch: userData.vendorBranch || null,
    cashierName: userData.cashierName || null,
    isAdmin: false,
  };
}

/**
 * Shared, server-authoritative voucher redemption eligibility evaluation.
 * Evaluates:
 * 1. Voucher status ('active') and authoritative unexpired server time
 * 2. Vendor association match
 * 3. Voucher claim PIN (if present / verified)
 * 4. Minimum spend requirement (against bill total)
 * 5. Campaign state ('active', 'paused', 'ended' allowed for valid vouchers; 'emergency_halt' forbidden)
 * 6. Reservation & sealed promise integrity (reservedAmountNaira === discountNaira && budgetReserved === true)
 * 7. Authoritative actual discount calculation (min(discountNaira, billAmountNaira))
 * 8. Dual-Path Exposure Authorization:
 *    - Normal voucher: currentSpent + actualDiscount <= campaignBudgetNaira
 *    - Verified legacy voucher: verified migrationBatchId, valid frozen baseline, and
 *      currentSpent + actualDiscount <= Math.max(campaignBudgetNaira, legacyAuthorizedExposureCeilingNaira)
 */
export function evaluateVoucherRedemptionEligibilityCore({
  voucherData,
  campaignData,
  vendorId,
  isAuthorizedAdmin,
  billAmount,
  voucherPin,
  requirePin = false,
  overrideNow,
}) {
  const nowMs = overrideNow ? overrideNow.getTime() : Date.now();
  const expiresAtMs = voucherData?.expiresAt?.toMillis
    ? voucherData.expiresAt.toMillis()
    : voucherData?.expiresAt?.toDate
      ? voucherData.expiresAt.toDate().getTime()
      : voucherData?.expiresAt
        ? new Date(voucherData.expiresAt).getTime()
        : 0;

  const isExpired = nowMs >= expiresAtMs;

  // 1. Voucher status check
  if (!voucherData) {
    return { eligible: false, reason: "voucher-not-found", message: "Meal voucher not found." };
  }
  if (voucherData.status === "redeemed") {
    return { eligible: false, reason: "already-redeemed", message: "This meal voucher has already been redeemed." };
  }
  if (isExpired || voucherData.status === "expired") {
    return { eligible: false, reason: "expired", message: "This meal voucher has expired and cannot be redeemed." };
  }
  if (voucherData.status !== "active") {
    return {
      eligible: false,
      reason: "inactive-voucher",
      message: `This meal voucher cannot be redeemed (status: ${voucherData.status}).`,
    };
  }

  // 2. Vendor Association Match
  const isVendorMatch = voucherData.vendorId === vendorId || (vendorId === "paywaka-demo-all" && isAuthorizedAdmin);
  if (!isVendorMatch) {
    return {
      eligible: false,
      reason: "vendor-mismatch",
      message: `This voucher is issued for a different vendor (${voucherData.vendorName || voucherData.vendorId}).`,
    };
  }

  // 3. Voucher PIN Verification (mandatory when requirePin is true or when voucherPin is provided)
  if (requirePin && voucherData.voucherPin) {
    if (voucherPin === undefined || voucherPin === null || !/^\d{4}$/.test(String(voucherPin).trim())) {
      return {
        eligible: false,
        reason: "invalid-pin",
        message: "Valid 4-digit customer voucher claim PIN is required to confirm customer presence.",
      };
    }
    if (String(voucherPin).trim() !== String(voucherData.voucherPin).trim()) {
      return { eligible: false, reason: "invalid-pin", message: "Incorrect 4-digit voucher claim PIN." };
    }
  } else if (voucherPin !== undefined && voucherPin !== null && String(voucherPin).trim() !== "") {
    if (String(voucherPin).trim() !== String(voucherData.voucherPin || "").trim()) {
      return { eligible: false, reason: "invalid-pin", message: "Incorrect 4-digit voucher claim PIN." };
    }
  }

  // 4. Minimum Spend Requirement
  const minSpend = Number(voucherData.minSpendNaira || 0);
  if (billAmount !== undefined && billAmount !== null && billAmount < minSpend) {
    return {
      eligible: false,
      reason: "min-spend-unmet",
      message: `Minimum spend requirement not met. Order total must be at least ₦${minSpend.toLocaleString()} (Provided: ₦${billAmount.toLocaleString()}).`,
    };
  }

  // 5. Campaign Lifecycle Check
  if (!campaignData) {
    return { eligible: false, reason: "campaign-not-found", message: "Associated meal campaign not found." };
  }

  if (campaignData.status === "emergency_halt") {
    return {
      eligible: false,
      reason: "campaign-halted",
      message: "The meal campaign for this offer is under emergency administrative halt.",
    };
  }

  if (!["active", "paused", "ended"].includes(campaignData.status)) {
    return {
      eligible: false,
      reason: "campaign-inactive",
      message: `The meal campaign for this offer is currently inactive (status: ${campaignData.status}).`,
    };
  }

  // 6. Reservation & Sealed Promise Integrity
  const nominalDiscount = Number(voucherData.discountNaira || 0);
  const reservedAmount = Number(voucherData.reservedAmountNaira || 0);
  const hasExplicitReservation =
    voucherData.budgetReserved !== undefined || voucherData.reservedAmountNaira !== undefined;

  if (hasExplicitReservation) {
    if (voucherData.budgetReserved !== true || reservedAmount !== nominalDiscount) {
      return {
        eligible: false,
        reason: "reservation-integrity-mismatch",
        message: "Voucher reservation integrity mismatch: reserved capacity does not match promised discount.",
      };
    }
  } else if (campaignData.migrationStatus === "ready") {
    return {
      eligible: false,
      reason: "reservation-integrity-mismatch",
      message: "Voucher has no active budget reservation in a ready campaign.",
    };
  }

  // 7. Authoritative Discount Calculation
  const actualDiscount =
    billAmount !== undefined && billAmount !== null
      ? Math.min(nominalDiscount, billAmount)
      : nominalDiscount;

  // 8. Dual-Path Exposure Authorization
  const currentSpent = Number(campaignData.campaignSpentNaira || 0);
  const campaignBudget = Number(campaignData.campaignBudgetNaira || 0);

  if (voucherData.isLegacyVoucher === true) {
    // Verified Legacy Voucher Path
    if (!voucherData.migrationBatchId || voucherData.migrationBatchId !== campaignData.migrationBatchId) {
      return {
        eligible: false,
        reason: "legacy-provenance-mismatch",
        message: "Legacy voucher migration batch does not match campaign.",
      };
    }

    // Verify original issuance time strictly precedes campaign migration completion (issuedAt < migrationCompletedAt)
    // Both issuedAt and canonical migrationCompletedAt MUST be valid Firestore Timestamps (no migratedAt fallback).
    const isFirestoreTimestamp = (ts) =>
      Boolean(ts && typeof ts.toMillis === "function" && Number.isFinite(ts.toMillis()));

    const validIssuedAt = isFirestoreTimestamp(voucherData.issuedAt);
    const validMigrationCompletedAt = isFirestoreTimestamp(campaignData.migrationCompletedAt);

    if (
      !validIssuedAt ||
      !validMigrationCompletedAt ||
      voucherData.issuedAt.toMillis() >= campaignData.migrationCompletedAt.toMillis()
    ) {
      return {
        eligible: false,
        reason: "legacy-provenance-mismatch",
        message: "Legacy voucher issuance timestamp must precede campaign migration completion.",
      };
    }

    const rawCeiling = campaignData.legacyAuthorizedExposureCeilingNaira;
    if (rawCeiling === undefined || rawCeiling === null || !Number.isFinite(Number(rawCeiling))) {
      return {
        eligible: false,
        reason: "legacy-baseline-missing",
        message: "Campaign historical legacy authorization baseline is missing or corrupted.",
      };
    }

    const legacyCeiling = Number(rawCeiling);
    const applicableExposureCeiling = Math.max(campaignBudget, legacyCeiling);

    if (currentSpent + actualDiscount > applicableExposureCeiling) {
      return {
        eligible: false,
        reason: "legacy-ceiling-exceeded",
        message: `Historical authorized legacy exposure ceiling exceeded (Limit: ₦${applicableExposureCeiling.toLocaleString()}, Required: ₦${(currentSpent + actualDiscount).toLocaleString()}).`,
      };
    }
  } else {
    // Normal Voucher Path
    if (currentSpent + actualDiscount > campaignBudget) {
      const remainingBudget = Math.max(0, campaignBudget - currentSpent);
      return {
        eligible: false,
        reason: "budget-exhausted",
        message: `Campaign promotional budget exhausted. Remaining budget: ₦${remainingBudget.toLocaleString()}.`,
      };
    }
  }

  return {
    eligible: true,
    reason: null,
    message: "Voucher is valid and eligible for redemption.",
    actualDiscount,
    reservedAmount: hasExplicitReservation ? reservedAmount : nominalDiscount,
  };
}

/**
 * Server-side voucher pre-validation for merchant cashier terminal.
 * Validates existence, vendor matching, status, expiry, and budget without mutating records.
 */
export async function validateMealVoucherForMerchantCore({
  cashierUid,
  voucherCodeOrId,
  vendorId,
  overrideNow,
}) {
  if (!cashierUid) {
    throw new HttpsError("unauthenticated", "Cashier authentication required.");
  }
  if (!voucherCodeOrId || typeof voucherCodeOrId !== "string") {
    throw new HttpsError("invalid-argument", "Valid voucherCode or voucherId is required.");
  }
  if (!vendorId || typeof vendorId !== "string") {
    throw new HttpsError("invalid-argument", "Valid vendorId is required.");
  }

  // 1. Verify Cashier Authorization against live Firestore user record
  const authResult = await verifyVendorAuthorizationCore({
    callerUid: cashierUid,
    targetVendorId: vendorId,
    requiredRole: "cashier",
  });
  const isAuthorizedAdmin = authResult.isAdmin;

  // 2. Lookup Voucher
  const trimmed = voucherCodeOrId.trim();
  let voucherDoc = await db.collection("meal_vouchers").doc(trimmed).get();
  if (!voucherDoc.exists) {
    const qSnap = await db.collection("meal_vouchers").where("voucherCode", "==", trimmed).limit(1).get();
    if (!qSnap.empty) {
      voucherDoc = qSnap.docs[0];
    }
  }

  if (!voucherDoc.exists) {
    throw new HttpsError("not-found", "Meal voucher not found.");
  }

  const voucherData = voucherDoc.data();
  const nowMs = overrideNow ? overrideNow.getTime() : Date.now();
  const expiresAtMs = voucherData.expiresAt?.toMillis
    ? voucherData.expiresAt.toMillis()
    : voucherData.expiresAt?.toDate
      ? voucherData.expiresAt.toDate().getTime()
      : new Date(voucherData.expiresAt).getTime();

  // 3. Fetch Campaign
  const campaignSnap = await db.collection("meal_campaigns").doc(voucherData.campaignId).get();
  const campaignData = campaignSnap.exists ? campaignSnap.data() : null;

  // 4. Shared Eligibility Evaluation
  const evalResult = evaluateVoucherRedemptionEligibilityCore({
    voucherData,
    campaignData,
    vendorId,
    isAuthorizedAdmin,
    overrideNow,
  });

  const campaignBudget = Number(campaignData?.campaignBudgetNaira || 100000);
  const campaignSpent = Number(campaignData?.campaignSpentNaira || 0);

  return {
    success: true,
    eligible: evalResult.eligible,
    reason: evalResult.reason,
    validationMessage: evalResult.message,
    voucher: {
      id: voucherDoc.id,
      voucherCode: voucherData.voucherCode,
      vendorId: voucherData.vendorId,
      vendorName: voucherData.vendorName,
      campaignId: voucherData.campaignId,
      offerId: voucherData.offerId,
      discountNaira: voucherData.discountNaira,
      minSpendNaira: voucherData.minSpendNaira,
      status: voucherData.status,
      budgetReserved: voucherData.budgetReserved ?? false,
      reservedAmountNaira: voucherData.reservedAmountNaira ?? voucherData.discountNaira ?? 0,
      isLegacyVoucher: voucherData.isLegacyVoucher ?? false,
      expiresAt: voucherData.expiresAt?.toDate ? voucherData.expiresAt.toDate().toISOString() : voucherData.expiresAt,
      isExpired: nowMs >= expiresAtMs,
      requiresPin: Boolean(voucherData.voucherPin),
    },
    campaign: {
      id: voucherData.campaignId,
      title: campaignData?.title || voucherData.vendorName,
      remainingBudgetNaira: Math.max(0, campaignBudget - campaignSpent),
      status: campaignData?.status || "active",
      migrationStatus: campaignData?.migrationStatus || "unmigrated",
    },
  };
}

/**
 * Authoritative Server-Side Voucher Redemption Engine.
 * Enforces all Phase 5 and Stage 2 atomic requirements:
 * - Cashier authorization against target vendor via live Firestore profile
 * - Voucher lookup & existence validation
 * - Voucher status & unexpired server-time validation
 * - Minimum spend rule enforcement
 * - Finite positive bill range validation (₦1 to ₦10,000,000)
 * - Deterministic document-level idempotency locking on meal_idempotency_records/{safeIdempotencyKey}
 * - Concurrency-safe cross-voucher collision prevention
 * - Campaign active/paused/ended lifecycle states supported
 * - Sealed promise integrity verification (reservedAmountNaira === discountNaira)
 * - Dual-path budget exposure authorization (Option A legacy vs strict normal)
 * - Atomic voucher status transition, redemption record creation, and reservation release
 */
export async function redeemMealVoucherMerchantCore({
  cashierUid,
  voucherCodeOrId,
  vendorId,
  vendorBranch,
  billAmountNaira,
  voucherPin,
  requirePin = false,
  idempotencyKey,
  overrideNow,
}) {
  if (!cashierUid) {
    throw new HttpsError("unauthenticated", "Cashier authentication required.");
  }
  if (!voucherCodeOrId || typeof voucherCodeOrId !== "string" || !voucherCodeOrId.trim()) {
    throw new HttpsError("invalid-argument", "Valid voucherCode or voucherId is required.");
  }
  if (!vendorId || typeof vendorId !== "string" || !vendorId.trim()) {
    throw new HttpsError("invalid-argument", "Valid vendorId is required.");
  }

  // Monetary Bill Total Validation: Finite positive amount in Naira
  const billAmount = Number(billAmountNaira);
  if (!Number.isFinite(billAmount) || billAmount <= 0 || billAmount > 10000000) {
    throw new HttpsError(
      "invalid-argument",
      "Valid positive finite bill total is required (between ₦1 and ₦10,000,000)."
    );
  }
  const normalizedBillAmount = Math.round(billAmount * 100) / 100;

  // Idempotency Key Validation: 8 to 128 characters, alphanumeric + hyphens/underscores
  if (idempotencyKey !== undefined && idempotencyKey !== null) {
    if (
      typeof idempotencyKey !== "string" ||
      !/^[a-zA-Z0-9_\-:]{8,128}$/.test(idempotencyKey.trim())
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Invalid idempotencyKey: must be an 8-128 character string containing only letters, numbers, hyphens, and underscores."
      );
    }
  }

  const safeIdempotencyKey =
    idempotencyKey && typeof idempotencyKey === "string" && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : `red_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  const nowMs = overrideNow ? overrideNow.getTime() : Date.now();
  const nowDate = new Date(nowMs);

  // 1. Pre-verify Cashier Authorization from live user profile
  const preAuth = await verifyVendorAuthorizationCore({
    callerUid: cashierUid,
    targetVendorId: vendorId,
    requiredRole: "cashier",
  });

  // 2. Pre-resolve voucher reference before entering transaction to avoid query locks
  const trimmed = voucherCodeOrId.trim();
  let voucherRef = db.collection("meal_vouchers").doc(trimmed);
  let resolvedVoucherSnap = await voucherRef.get();
  if (!resolvedVoucherSnap.exists) {
    const qSnap = await db.collection("meal_vouchers").where("voucherCode", "==", trimmed).limit(1).get();
    if (!qSnap.empty) {
      resolvedVoucherSnap = qSnap.docs[0];
      voucherRef = resolvedVoucherSnap.ref;
    }
  }
  if (!resolvedVoucherSnap.exists) {
    throw new HttpsError("not-found", "Meal voucher not found.");
  }

  logger.info(`[REDEEM_CORE] Executing for cashier=${cashierUid}, voucher=${voucherCodeOrId}, vendor=${vendorId}, bill=${normalizedBillAmount}, idem=${safeIdempotencyKey}`);

  const result = await db.runTransaction(async (t) => {
    logger.info(`[REDEEM_TRANSACTION] Started transaction for ${voucherCodeOrId}`);
    // Re-verify Cashier Authorization inside transaction from live user profile
    const cashierRef = db.collection("users").doc(cashierUid);
    const cashierSnap = await t.get(cashierRef);
    if (!cashierSnap.exists) {
      throw new HttpsError("permission-denied", "Cashier user account not found.");
    }
    const cashierData = cashierSnap.data() || {};
    const isAuthorizedAdmin = cashierData.role === "admin" || cashierData.isAdmin === true;
    const isAuthorizedVendor =
      cashierData.role === "vendor" &&
      (cashierData.vendorId === vendorId || (cashierData.vendorId === "paywaka-demo-all" && isAuthorizedAdmin));

    if (!isAuthorizedAdmin && !isAuthorizedVendor) {
      throw new HttpsError(
        "permission-denied",
        "Cashier is not authorized for this merchant. User must hold the 'vendor' role for this vendor."
      );
    }

    // 2. Lookup Voucher inside transaction by direct document reference
    const voucherDoc = await t.get(voucherRef);
    if (!voucherDoc.exists) {
      throw new HttpsError("not-found", "Meal voucher not found.");
    }
    const voucherData = voucherDoc.data();

    // 3. Deterministic Document-Level Idempotency Locking
    const idemRef = db.collection("meal_idempotency_records").doc(safeIdempotencyKey);
    const idemDoc = await t.get(idemRef);

    if (idemDoc.exists) {
      const prior = idemDoc.data();
      // Ensure the key belongs to the exact same voucher
      if (prior.voucherId !== voucherDoc.id) {
        throw new HttpsError(
          "already-exists",
          `Idempotency key collision: this key was already used for a different voucher (${prior.voucherCode || prior.voucherId}).`
        );
      }
      // Ensure vendor matches
      if (prior.vendorId !== vendorId) {
        throw new HttpsError(
          "already-exists",
          "Idempotency key collision: this key was previously used for a different vendor."
        );
      }

      // Ensure original cashier identity matches: prevent information leakage across cashiers
      if (prior.cashierUid !== cashierUid && !isAuthorizedAdmin) {
        throw new HttpsError(
          "permission-denied",
          "Idempotency conflict: this key is bound to a redemption initiated by another cashier."
        );
      }

      // Ensure request parameters (billAmountNaira) match original logical request
      if (Math.abs(Number(prior.billAmountNaira || 0) - normalizedBillAmount) > 0.01) {
        throw new HttpsError(
          "invalid-argument",
          `Idempotency conflict: this key was already used with a different bill amount (₦${prior.billAmountNaira}).`
        );
      }

      // Verify voucher PIN if voucher requires it
      if (requirePin && voucherData.voucherPin) {
        if (voucherPin === undefined || voucherPin === null || String(voucherPin).trim() !== String(voucherData.voucherPin).trim()) {
          throw new HttpsError("permission-denied", "Incorrect 4-digit voucher claim PIN.");
        }
      } else if (voucherData.voucherPin && voucherPin !== undefined && voucherPin !== null && String(voucherPin).trim() !== "") {
        if (String(voucherPin).trim() !== String(voucherData.voucherPin).trim()) {
          throw new HttpsError("permission-denied", "Incorrect 4-digit voucher claim PIN.");
        }
      }

      // Legitimate idempotent retry: return exact original result with zero mutation
      return {
        success: true,
        idempotent: true,
        redemptionId: prior.redemptionId,
        redemptionReference: prior.redemptionReference,
        voucherId: voucherDoc.id,
        voucherCode: voucherData.voucherCode,
        billAmountNaira: prior.billAmountNaira,
        discountNaira: prior.discountNaira,
        discountAppliedNaira: prior.discountNaira,
        finalPayableNaira: prior.finalPayableNaira,
        vendorId: prior.vendorId,
        vendorName: prior.vendorName,
        vendorBranch: prior.vendorBranch,
        redeemedAt: prior.redeemedAt?.toDate ? prior.redeemedAt.toDate().toISOString() : prior.redeemedAt,
        message: "Voucher already redeemed with this claim request.",
      };
    }

    // 4. Fetch Campaign & Public Offer inside transaction
    const campaignRef = db.collection("meal_campaigns").doc(voucherData.campaignId);
    const campaignDoc = await t.get(campaignRef);
    if (!campaignDoc.exists) {
      throw new HttpsError("not-found", "Associated meal campaign not found.");
    }
    const campaignData = campaignDoc.data();

    const pmoRef = db.collection("public_meal_offers").doc(voucherData.campaignId);
    const pmoSnap = await t.get(pmoRef);

    // 5. Shared Server-Authoritative Eligibility Check
    const evalResult = evaluateVoucherRedemptionEligibilityCore({
      voucherData,
      campaignData,
      vendorId,
      isAuthorizedAdmin,
      billAmount: normalizedBillAmount,
      voucherPin,
      requirePin,
      overrideNow,
    });

    if (!evalResult.eligible) {
      switch (evalResult.reason) {
        case "already-redeemed":
        case "expired":
        case "inactive-voucher":
        case "min-spend-unmet":
        case "campaign-halted":
        case "campaign-inactive":
        case "reservation-integrity-mismatch":
        case "legacy-baseline-missing":
          throw new HttpsError("failed-precondition", evalResult.message);
        case "vendor-mismatch":
        case "invalid-pin":
        case "legacy-provenance-mismatch":
          throw new HttpsError("permission-denied", evalResult.message);
        case "campaign-not-found":
          throw new HttpsError("not-found", evalResult.message);
        case "budget-exhausted":
        case "legacy-ceiling-exceeded":
          throw new HttpsError("resource-exhausted", evalResult.message);
        default:
          throw new HttpsError("failed-precondition", evalResult.message);
      }
    }

    // Authoritative Calculations
    const actualDiscount = evalResult.actualDiscount;
    const finalPayable = Math.max(0, normalizedBillAmount - actualDiscount);
    const reservedAmount = evalResult.reservedAmount;

    // 6. Generate Unique Redemption IDs
    const randomSuffix = Math.random().toString(36).substring(2, 6);
    const redemptionId = `red_${voucherDoc.id.replace(/^vch_/, "").slice(0, 8)}_${Date.now().toString(36)}_${randomSuffix}`;
    const redemptionReference = `PWK-RED-${Math.floor(100000 + Math.random() * 900000)}`;
    const branchName = vendorBranch || cashierData.vendorBranch || "Victoria Island • Lagos";

    // 7. Atomic Write: Update Voucher document in meal_vouchers
    t.update(voucherRef, {
      status: "redeemed",
      budgetReserved: false,
      redeemedAt: admin.firestore.Timestamp.fromDate(nowDate),
      redeemedByVendorStaffUid: cashierUid,
      redeemedVendorBranch: branchName,
      redemptionId: redemptionId,
      billAmountNaira: normalizedBillAmount,
      actualDiscountNaira: actualDiscount,
      finalPayableNaira: finalPayable,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // 8. Atomic Write: Increment Campaign Spent, Release Reservation & Count
    const campaignUpdates = {
      campaignSpentNaira: admin.firestore.FieldValue.increment(actualDiscount),
      redemptionCount: admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    if (reservedAmount > 0) {
      campaignUpdates.campaignReservedNaira = admin.firestore.FieldValue.increment(-reservedAmount);
    }
    if (voucherData.isLegacyVoucher === true && reservedAmount > 0) {
      campaignUpdates.outstandingLegacyReservedNaira = admin.firestore.FieldValue.increment(-reservedAmount);
    }
    t.update(campaignRef, campaignUpdates);

    // 8b. Clear activeVoucherId on users/{userId}/mealClaims/{offerId} so customer can purchase their 2nd voucher if under lifetime limit
    const claimOfferKey = voucherData.offerId || voucherData.campaignId;
    if (voucherData.userId && claimOfferKey) {
      const userClaimRef = db
        .collection("users")
        .doc(voucherData.userId)
        .collection("mealClaims")
        .doc(claimOfferKey);
      t.set(
        userClaimRef,
        {
          activeVoucherId: null,
          activeVoucherExpiresAt: null,
          lastRedeemedVoucherId: voucherDoc.id,
          lastRedeemedAt: admin.firestore.Timestamp.fromDate(nowDate),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    // 8c. Touch public_meal_offers/{campaignId} so real-time listeners sync immediately
    if (pmoSnap.exists) {
      t.update(pmoRef, {
        lastRedemptionAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    // 9. Atomic Write: Create Immutable Redemption Audit Document in meal_redemptions
    const redemptionDocRef = db.collection("meal_redemptions").doc(redemptionId);
    t.set(redemptionDocRef, {
      id: redemptionId,
      redemptionReference: redemptionReference,
      voucherId: voucherDoc.id,
      voucherCode: voucherData.voucherCode || voucherDoc.id,
      userId: voucherData.userId || null,
      vendorId: vendorId,
      vendorName: voucherData.vendorName || "Partner Vendor",
      vendorBranch: branchName,
      campaignId: voucherData.campaignId || null,
      offerId: voucherData.offerId || null,
      cashierUid: cashierUid,
      cashierName: cashierData.cashierName || "Demo Cashier",
      billAmountNaira: normalizedBillAmount,
      discountNaira: actualDiscount,
      finalPayableNaira: finalPayable,
      status: "completed",
      idempotencyKey: safeIdempotencyKey,
      redeemedAt: admin.firestore.Timestamp.fromDate(nowDate),
      createdAt: admin.firestore.Timestamp.fromDate(nowDate),
    });

    // 10. Atomic Write: Deterministic idempotency lock record in meal_idempotency_records
    t.set(idemRef, {
      idempotencyKey: safeIdempotencyKey,
      voucherId: voucherDoc.id,
      voucherCode: voucherData.voucherCode || voucherDoc.id,
      vendorId: vendorId,
      vendorName: voucherData.vendorName || "Partner Vendor",
      vendorBranch: branchName,
      cashierUid: cashierUid,
      redemptionId: redemptionId,
      redemptionReference: redemptionReference,
      billAmountNaira: normalizedBillAmount,
      discountNaira: actualDiscount,
      finalPayableNaira: finalPayable,
      redeemedAt: admin.firestore.Timestamp.fromDate(nowDate),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // 11. Atomic Write: Audit Log in admin_audit_logs
    const auditRef = db.collection("admin_audit_logs").doc();
    t.set(auditRef, {
      action: "MEAL_VOUCHER_REDEMPTION",
      redemptionId: redemptionId,
      voucherId: voucherDoc.id,
      voucherCode: voucherData.voucherCode || voucherDoc.id,
      cashierUid: cashierUid,
      vendorId: voucherData.vendorId,
      discountNaira: actualDiscount,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
    });

    return {
      success: true,
      redemptionId: redemptionId,
      redemptionReference: redemptionReference,
      voucherId: voucherDoc.id,
      voucherCode: voucherData.voucherCode,
      billAmountNaira: normalizedBillAmount,
      discountNaira: actualDiscount,
      discountAppliedNaira: actualDiscount,
      finalPayableNaira: finalPayable,
      vendorId: voucherData.vendorId,
      vendorName: voucherData.vendorName,
      vendorBranch: branchName,
      redeemedAt: nowDate.toISOString(),
      message: "Voucher successfully validated and redeemed.",
    };
  });

  if (result?.success && !result?.idempotent) {
    logger.info(`✅ Meal voucher ${result.voucherId} (${result.voucherCode}) redeemed at ${result.vendorName} by cashier ${cashierUid} (Bill: ₦${result.billAmountNaira}, Discount: ₦${result.discountNaira}, Paid: ₦${result.finalPayableNaira}).`);
  }

  return result;
}

/**
 * Migration Engine for Campaign Budget Reservations and Legacy Provenance.
 * Enforces:
 * - Lease-based worker ownership with monotonically increasing workerFencingGeneration
 * - Immutable migrationBatchId stamped on campaign and all legacy vouchers
 * - Paginated voucher backfill (batches of 50)
 * - Quarantine of vouchers missing server-created issuedAt or valid discount amounts
 * - Expiry reconciliation against authoritative server time
 * - Frozen historical authorization baseline:
 *     legacyAuthorizedExposureCeilingNaira = campaignBudgetAtMigrationNaira + legacyOverCommitmentInitialNaira
 * - Campaign readiness only finalized after reconciliation sweep succeeds
 */
export async function migrateCampaignReservationsCore({
  campaignId,
  workerId,
  batchSize = 50,
  overrideNow,
}) {
  if (!campaignId || typeof campaignId !== "string") {
    throw new HttpsError("invalid-argument", "Valid campaignId is required.");
  }
  const effectiveWorkerId = workerId || `worker_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const nowMs = overrideNow ? overrideNow.getTime() : Date.now();
  const nowDate = new Date(nowMs);
  const leaseDurationMs = 90000; // 90 seconds
  const leaseExpiresAtMs = nowMs + leaseDurationMs;

  const campaignRef = db.collection("meal_campaigns").doc(campaignId);

  // 1. Acquire Migration Lease & Monotonic Fencing Generation in Transaction
  const lockResult = await db.runTransaction(async (t) => {
    const campaignDoc = await t.get(campaignRef);
    if (!campaignDoc.exists) {
      throw new HttpsError("not-found", `Meal campaign ${campaignId} not found.`);
    }
    const campData = campaignDoc.data();

    // If already ready, migration is complete!
    if (campData.migrationStatus === "ready") {
      return {
        status: "already_ready",
        campaignId,
        migrationBatchId: campData.migrationBatchId,
        migrationCompletedAt: campData.migrationCompletedAt || campData.migratedAt || null,
        legacyAuthorizedExposureCeilingNaira: campData.legacyAuthorizedExposureCeilingNaira,
      };
    }

    if (campData.migrationStatus === "quarantined") {
      throw new HttpsError(
        "failed-precondition",
        `Campaign ${campaignId} is quarantined and requires administrative review.`
      );
    }

    // Check existing lock if migrating
    if (campData.migrationStatus === "migrating" && campData.migrationLock) {
      const lock = campData.migrationLock;
      const lockExpiryMs = lock.leaseExpiresAt?.toMillis
        ? lock.leaseExpiresAt.toMillis()
        : lock.leaseExpiresAt?.toDate
          ? lock.leaseExpiresAt.toDate().getTime()
          : 0;

      // If lease is still valid and held by another worker, block
      if (nowMs < lockExpiryMs && lock.workerId !== effectiveWorkerId) {
        throw new HttpsError(
          "failed-precondition",
          `Campaign is locked by active worker ${lock.workerId} (lease expires in ${Math.round((lockExpiryMs - nowMs) / 1000)}s).`
        );
      }
    }

    // Monotonically increment fencing generation
    const currentGen = Number(campData.migrationLock?.workerFencingGeneration || 0);
    const nextFencingGeneration = currentGen + 1;

    // Immutable migrationBatchId (created once per campaign migration identity)
    const migrationBatchId =
      campData.migrationBatchId || `mig_${campaignId.slice(-6)}_${Date.now().toString(36)}`;

    // Set lease
    t.update(campaignRef, {
      migrationStatus: "migrating",
      migrationBatchId: migrationBatchId,
      migrationLock: {
        workerId: effectiveWorkerId,
        workerFencingGeneration: nextFencingGeneration,
        acquiredAt: admin.firestore.Timestamp.fromDate(nowDate),
        leaseExpiresAt: admin.firestore.Timestamp.fromMillis(leaseExpiresAtMs),
      },
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return {
      status: "lease_acquired",
      campaignId,
      workerId: effectiveWorkerId,
      workerFencingGeneration: nextFencingGeneration,
      migrationBatchId,
    };
  });

  if (lockResult.status === "already_ready") {
    return lockResult;
  }

  const { workerFencingGeneration, migrationBatchId } = lockResult;

  // 2. Paginated Voucher Backfill Loop
  let hasMore = true;
  let lastDoc = null;
  let totalProcessed = 0;
  let totalQuarantined = 0;
  let totalExpired = 0;
  let totalReservedNaira = 0;

  while (hasMore) {
    let q = db
      .collection("meal_vouchers")
      .where("campaignId", "==", campaignId)
      .limit(batchSize);

    if (lastDoc) {
      q = q.startAfter(lastDoc);
    }

    const snap = await q.get();
    if (snap.empty) {
      hasMore = false;
      break;
    }

    lastDoc = snap.docs[snap.docs.length - 1];

    // Process this page in a transaction with fencing verification
    const pageResult = await db.runTransaction(async (t) => {
      // Re-verify fencing token on campaign
      const campDoc = await t.get(campaignRef);
      if (!campDoc.exists) {
        throw new HttpsError("not-found", "Campaign document missing during migration.");
      }
      const cData = campDoc.data();
      const currentGen = cData.migrationLock?.workerFencingGeneration;
      if (currentGen !== workerFencingGeneration || cData.migrationLock?.workerId !== effectiveWorkerId) {
        throw new HttpsError(
          "aborted",
          `Fencing fence trip: Worker ${effectiveWorkerId} lost lease (camp gen: ${currentGen}, worker gen: ${workerFencingGeneration}). Migration aborted.`
        );
      }

      let pageReserved = 0;
      let pageQuarantined = 0;
      let pageExpired = 0;

      for (const vDoc of snap.docs) {
        const vData = vDoc.data();

        // Already migrated in a previous run?
        if (vData.budgetReserved === true && vData.migrationBatchId === migrationBatchId) {
          if (vData.status === "active") {
            pageReserved += Number(vData.reservedAmountNaira || vData.discountNaira || 0);
          }
          continue;
        }

        // Check server-created issuedAt timestamp & discount validity
        const hasValidIssuedAt =
          vData.issuedAt &&
          (typeof vData.issuedAt.toDate === "function" ||
            vData.issuedAt._seconds !== undefined ||
            vData.issuedAt instanceof Date);
        const hasValidDiscount = Number.isFinite(Number(vData.discountNaira)) && Number(vData.discountNaira) > 0;

        if (!hasValidIssuedAt || !hasValidDiscount) {
          // QUARANTINE!
          const qRef = db.collection("quarantined_meal_vouchers").doc(vDoc.id);
          t.set(qRef, {
            originalVoucherId: vDoc.id,
            campaignId: campaignId,
            quarantineReason: !hasValidIssuedAt ? "MISSING_OR_INVALID_ISSUED_AT" : "INVALID_DISCOUNT_AMOUNT",
            quarantinedAt: admin.firestore.Timestamp.fromDate(nowDate),
            quarantinedByWorker: effectiveWorkerId,
            workerFencingGeneration,
            voucherData: vData,
          });
          t.update(vDoc.ref, {
            status: "quarantined",
            quarantinedAt: admin.firestore.Timestamp.fromDate(nowDate),
            budgetReserved: false,
            isLegacyVoucher: true,
            migrationBatchId: migrationBatchId,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          pageQuarantined++;
          continue;
        }

        // Authoritative Expiry Check
        const expMs = vData.expiresAt?.toMillis
          ? vData.expiresAt.toMillis()
          : vData.expiresAt?.toDate
            ? vData.expiresAt.toDate().getTime()
            : new Date(vData.expiresAt).getTime();

        if (nowMs >= expMs || vData.status === "expired") {
          t.update(vDoc.ref, {
            status: "expired",
            budgetReserved: false,
            isLegacyVoucher: true,
            migrationBatchId: migrationBatchId,
            migratedAt: admin.firestore.Timestamp.fromDate(nowDate),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          pageExpired++;
          continue;
        }

        // Active unexpired legacy voucher -> Reserve capacity!
        if (vData.status === "active") {
          const discount = Number(vData.discountNaira);
          t.update(vDoc.ref, {
            budgetReserved: true,
            reservedAmountNaira: discount,
            isLegacyVoucher: true,
            migrationBatchId: migrationBatchId,
            migratedAt: admin.firestore.Timestamp.fromDate(nowDate),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          pageReserved += discount;
        }
      }

      return { pageReserved, pageQuarantined, pageExpired, count: snap.docs.length };
    });

    totalProcessed += pageResult.count;
    totalQuarantined += pageResult.pageQuarantined;
    totalExpired += pageResult.pageExpired;
    totalReservedNaira += pageResult.pageReserved;

    if (snap.docs.length < batchSize) {
      hasMore = false;
    }
  }

  // 3. Final Reconciliation Sweep & Freeze Historical Baseline
  const finalResult = await db.runTransaction(async (t) => {
    const campDoc = await t.get(campaignRef);
    if (!campDoc.exists) {
      throw new HttpsError("not-found", "Campaign not found at final reconciliation.");
    }
    const cData = campDoc.data();

    // Verify fencing lease is still held by this worker
    if (
      cData.migrationLock?.workerFencingGeneration !== workerFencingGeneration ||
      cData.migrationLock?.workerId !== effectiveWorkerId
    ) {
      throw new HttpsError(
        "aborted",
        `Fencing lease lost before finalization (camp gen: ${cData.migrationLock?.workerFencingGeneration}, worker gen: ${workerFencingGeneration}).`
      );
    }

    const campaignBudgetAtMigrationNaira = Number(cData.campaignBudgetNaira || 100000);
    const campaignSpentNaira = Number(cData.campaignSpentNaira || 0);

    // Sum all active reserved amounts for this campaign & migration batch
    const totalExposureAtMigration = campaignSpentNaira + totalReservedNaira;
    const legacyOverCommitmentInitialNaira = Math.max(0, totalExposureAtMigration - campaignBudgetAtMigrationNaira);
    const legacyAuthorizedExposureCeilingNaira = campaignBudgetAtMigrationNaira + legacyOverCommitmentInitialNaira;

    // Mark campaign ready and freeze historical baseline!
    t.update(campaignRef, {
      migrationStatus: "ready",
      migrationBatchId: migrationBatchId,
      campaignBudgetAtMigrationNaira,
      legacyOverCommitmentInitialNaira,
      legacyAuthorizedExposureCeilingNaira,
      campaignReservedNaira: totalReservedNaira,
      outstandingLegacyReservedNaira: totalReservedNaira,
      migrationLock: null,
      migrationCompletedAt: admin.firestore.Timestamp.fromDate(nowDate),
      migratedAt: admin.firestore.Timestamp.fromDate(nowDate),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return {
      status: "ready",
      campaignId,
      migrationBatchId,
      migrationCompletedAt: admin.firestore.Timestamp.fromDate(nowDate),
      campaignBudgetAtMigrationNaira,
      legacyOverCommitmentInitialNaira,
      legacyAuthorizedExposureCeilingNaira,
      totalReservedNaira,
      totalProcessed,
      totalQuarantined,
      totalExpired,
    };
  });

  logger.info(`✅ Campaign ${campaignId} successfully migrated to ready: Reserved=₦${finalResult.totalReservedNaira}, Ceiling=₦${finalResult.legacyAuthorizedExposureCeilingNaira}, Quarantined=${finalResult.totalQuarantined}.`);
  return finalResult;
}

/**
 * Standalone Expiry Reconciliation Engine.
 * - Finds expired active vouchers reliably through pagination
 * - Marks vouchers expired and atomically releases promotional capacity
 * - Avoids conflicting with active migration workers (skips migrating campaigns)
 * - Retries failed items safely
 */
export async function reconcileExpiredVouchersCore({
  campaignId,
  batchSize = 100,
  overrideNow,
}) {
  const nowMs = overrideNow ? overrideNow.getTime() : Date.now();
  const nowDate = new Date(nowMs);
  const nowTimestamp = admin.firestore.Timestamp.fromDate(nowDate);

  let q = db
    .collection("meal_vouchers")
    .where("status", "==", "active")
    .where("expiresAt", "<=", nowTimestamp)
    .limit(batchSize);

  if (campaignId) {
    q = db
      .collection("meal_vouchers")
      .where("campaignId", "==", campaignId)
      .where("status", "==", "active")
      .where("expiresAt", "<=", nowTimestamp)
      .limit(batchSize);
  }

  const snap = await q.get();
  if (snap.empty) {
    return { success: true, reconciledCount: 0, totalReleasedNaira: 0 };
  }

  let reconciledCount = 0;
  let quarantinedCount = 0;
  let totalReleasedNaira = 0;

  for (const vDoc of snap.docs) {
    const vRef = vDoc.ref;
    try {
      const singleResult = await db.runTransaction(async (t) => {
        const vSnap = await t.get(vRef);
        if (!vSnap.exists) return null;
        const vData = vSnap.data();

        // Verify still active and unexpired in transaction
        if (vData.status !== "active") return null;

        const expMs = vData.expiresAt?.toMillis
          ? vData.expiresAt.toMillis()
          : vData.expiresAt?.toDate
            ? vData.expiresAt.toDate().getTime()
            : new Date(vData.expiresAt).getTime();

        if (nowMs < expMs) return null;

        // Public projection & quarantine checks (must be read before any writes)
        const pmoRef = db.collection("public_meal_offers").doc(vData.campaignId);
        const pmoSnap = await t.get(pmoRef);
        const qRef = db.collection("quarantined_meal_campaigns").doc(vData.campaignId);
        const qSnap = await t.get(qRef);

        // Fetch parent campaign
        const cRef = db.collection("meal_campaigns").doc(vData.campaignId);
        const cSnap = await t.get(cRef);
        if (!cSnap.exists) {
          // Orphaned voucher: parent campaign document does not exist.
          // Quarantine safely without attempting to decrement a nonexistent campaign reservation.
          const qVoucherRef = db.collection("quarantined_meal_vouchers").doc(vDoc.id);
          t.set(qVoucherRef, {
            originalVoucherId: vDoc.id,
            campaignId: vData.campaignId || null,
            quarantineReason: "ORPHANED_CAMPAIGN_NOT_FOUND",
            quarantinedAt: admin.firestore.Timestamp.fromDate(nowDate),
            quarantinedByWorker: "expiry_worker",
            voucherData: vData,
          });
          t.update(vRef, {
            status: "quarantined",
            quarantinedAt: admin.firestore.Timestamp.fromDate(nowDate),
            budgetReserved: false,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          return { releasedNaira: 0, quarantined: true };
        }
        const cData = cSnap.data();

        // Migration-Readiness Gate: Only process reservation accounting when migrationStatus === "ready".
        // Campaigns in 'pending', 'unmigrated', 'migrating', 'reconciling', or 'quarantined' states
        // MUST be skipped without mutating voucher status, campaign counters, or reservation flags.
        if (cData.migrationStatus !== "ready") {
          return null;
        }

        const reservedAmount = Number(
          vData.reservedAmountNaira || (vData.budgetReserved ? vData.discountNaira : 0)
        );
        const shouldRelease = vData.budgetReserved === true && reservedAmount > 0;

        // Mark voucher expired and release reservation
        t.update(vRef, {
          status: "expired",
          budgetReserved: false,
          expiredReconciledAt: admin.firestore.Timestamp.fromDate(nowDate),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        if (shouldRelease) {
          const campaignUpdates = {
            campaignReservedNaira: admin.firestore.FieldValue.increment(-reservedAmount),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          };
          if (vData.isLegacyVoucher === true) {
            campaignUpdates.outstandingLegacyReservedNaira = admin.firestore.FieldValue.increment(-reservedAmount);
          }
          t.update(cRef, campaignUpdates);
        }

        // Synchronize public projection availability or enforce quarantine deactivation
        const currentReserved = Number(cData.campaignReservedNaira || 0);
        const newReserved = Math.max(0, currentReserved - (shouldRelease ? reservedAmount : 0));
        const budget = Number(cData.campaignBudgetNaira || 0);
        const spent = Number(cData.campaignSpentNaira || 0);
        const availableCap = budget - (spent + newReserved);
        const discount = Number(cData.discountNaira || 0);
        const isNowAvailable = availableCap >= discount;

        if (qSnap.exists || cData.migrationStatus !== "ready" || cData.status !== "active") {
          // If quarantined, unmigrated, or inactive, NEVER republish! If projection exists, remove it!
          if (pmoSnap.exists) {
            t.delete(pmoRef);
          }
        } else {
          if (pmoSnap.exists) {
            t.update(pmoRef, {
              isAvailable: isNowAvailable,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          } else if (Number(cData.minSpendNaira || 0) >= discount) {
            t.set(pmoRef, {
              id: vData.campaignId,
              campaignId: vData.campaignId,
              offerId: cData.offerId || vData.campaignId,
              vendorId: cData.vendorId || vData.vendorId,
              vendorName: cData.vendorName || vData.vendorName || "Partner Vendor",
              title: cData.title || "Meal Voucher",
              pointsCost: Number(cData.pointsCost || 0),
              discountNaira: discount,
              minSpendNaira: Number(cData.minSpendNaira || 0),
              isAvailable: isNowAvailable,
              status: cData.status,
              createdAt: cData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        }

        return { releasedNaira: shouldRelease ? reservedAmount : 0, quarantined: false };
      });

      if (singleResult) {
        if (singleResult.quarantined) {
          quarantinedCount++;
        } else {
          reconciledCount++;
        }
        totalReleasedNaira += singleResult.releasedNaira;
      }
    } catch (err) {
      logger.error(`Error reconciling expired voucher ${vDoc.id}:`, err);
    }
  }

  logger.info(`🕒 Expired vouchers reconciliation completed: ${reconciledCount} vouchers expired, ${quarantinedCount} orphaned vouchers quarantined, ₦${totalReleasedNaira} reserved released.`);
  return { success: true, reconciledCount, quarantinedCount, totalReleasedNaira };
}

/**
 * Vendor Owner & Administrator Campaign Budget Update Engine.
 * Enforces:
 * - Vendor owner can increase/update the budget of their own campaign within ₦200,000 cap.
 * - Cross-vendor changes: strictly denied with permission-denied.
 * - Cashier and regular customer: strictly denied with permission-denied.
 * - Administrator: authorized across campaigns, subject to ₦200,000 cap and immutability invariants.
 * - Campaign spending and reservation totals cannot be reset or edited through budget update.
 * - The immutable historical migration baseline remains unchanged after budget increases.
 * - Budgets above ₦200,000 are rejected (no unapproved above-cap workflow).
 */
export async function updateCampaignBudgetCore({
  callerUid,
  adminUid,
  campaignId,
  newBudgetNaira,
}) {
  const effectiveCallerUid = callerUid || adminUid;
  if (!effectiveCallerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to update campaign budget.");
  }
  if (!campaignId || typeof campaignId !== "string") {
    throw new HttpsError("invalid-argument", "Valid campaignId is required.");
  }

  const budget = Number(newBudgetNaira);
  if (!Number.isFinite(budget) || budget <= 0 || budget > 200000) {
    throw new HttpsError(
      "invalid-argument",
      "Budget must be a finite number between ₦1 and ₦200,000 (MVP ceiling)."
    );
  }

  const campRef = db.collection("meal_campaigns").doc(campaignId);

  return await db.runTransaction(async (t) => {
    const cSnap = await t.get(campRef);
    if (!cSnap.exists) {
      throw new HttpsError("not-found", "Campaign not found.");
    }
    const cData = cSnap.data();

    const pmoRef = db.collection("public_meal_offers").doc(campaignId);
    const pmoSnap = await t.get(pmoRef);
    const qRef = db.collection("quarantined_meal_campaigns").doc(campaignId);
    const qSnap = await t.get(qRef);

    // Verify Authorization: Must be system admin OR vendor owner of this specific vendor
    await verifyVendorAuthorizationCore({
      callerUid: effectiveCallerUid,
      targetVendorId: cData.vendorId,
      requiredRole: "owner",
    });

    const currentSpent = Number(cData.campaignSpentNaira || 0);
    const currentReserved = Number(cData.campaignReservedNaira || 0);
    const committedExposure = currentSpent + currentReserved;

    if (budget < committedExposure) {
      throw new HttpsError(
        "invalid-argument",
        `New budget cannot be less than current committed promotional exposure (₦${committedExposure.toLocaleString()}).`
      );
    }

    // Update campaign budget ONLY.
    // Spending, reservations, and historical migration baseline fields remain strictly IMMUTABLE!
    t.update(campRef, {
      campaignBudgetNaira: budget,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const newCapacity = budget - committedExposure;
    const discount = Number(cData.discountNaira || 0);
    const isAvail =
      cData.status === "active" &&
      cData.migrationStatus === "ready" &&
      newCapacity >= discount;

    if (qSnap.exists || cData.migrationStatus !== "ready" || cData.status !== "active") {
      if (pmoSnap.exists) {
        t.delete(pmoRef);
      }
    } else {
      if (pmoSnap.exists) {
        t.update(pmoRef, {
          isAvailable: isAvail,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } else if (Number(cData.minSpendNaira || 0) >= discount) {
        t.set(pmoRef, {
          id: campaignId,
          campaignId,
          offerId: cData.offerId || campaignId,
          vendorId: cData.vendorId,
          vendorName: cData.vendorName || cData.vendorId,
          title: cData.title || "Meal Voucher",
          pointsCost: Number(cData.pointsCost || 0),
          discountNaira: discount,
          minSpendNaira: Number(cData.minSpendNaira || 0),
          isAvailable: isAvail,
          status: cData.status,
          createdAt: cData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    return {
      success: true,
      campaignId,
      vendorId: cData.vendorId,
      newBudgetNaira: budget,
      previousBudgetNaira: Number(cData.campaignBudgetNaira || 0),
      historicalBaselineUntouched: true,
    };
  });
}

/**
 * Administrative Campaign Lifecycle Status Update.
 * Enforces canonical statuses: 'active', 'paused', 'ended', 'emergency_halt'.
 */
export async function updateCampaignStatusCore({
  adminUid,
  campaignId,
  newStatus,
}) {
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required.");
  }
  const adminSnap = await db.collection("users").doc(adminUid).get();
  const aData = adminSnap.data() || {};
  if (aData.role !== "admin" && aData.isAdmin !== true) {
    throw new HttpsError("permission-denied", "Admin role required to update campaign status.");
  }

  const allowedStatuses = ["active", "paused", "ended", "emergency_halt"];
  if (!allowedStatuses.includes(newStatus)) {
    throw new HttpsError(
      "invalid-argument",
      `Invalid status: must be one of ${allowedStatuses.join(", ")}.`
    );
  }

  const campRef = db.collection("meal_campaigns").doc(campaignId);
  return await db.runTransaction(async (t) => {
    const cSnap = await t.get(campRef);
    if (!cSnap.exists) {
      throw new HttpsError("not-found", "Campaign not found.");
    }
    const cData = cSnap.data();

    const pmoRef = db.collection("public_meal_offers").doc(campaignId);
    const pmoSnap = await t.get(pmoRef);
    const qRef = db.collection("quarantined_meal_campaigns").doc(campaignId);
    const qSnap = await t.get(qRef);

    t.update(campRef, {
      status: newStatus,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const currentSpent = Number(cData.campaignSpentNaira || 0);
    const currentReserved = Number(cData.campaignReservedNaira || 0);
    const budget = Number(cData.campaignBudgetNaira || 0);
    const availableCap = budget - (currentSpent + currentReserved);
    const discount = Number(cData.discountNaira || 0);
    const isAvail =
      newStatus === "active" &&
      cData.migrationStatus === "ready" &&
      availableCap >= discount;

    if (qSnap.exists || cData.migrationStatus !== "ready" || newStatus !== "active") {
      if (pmoSnap.exists) {
        t.update(pmoRef, {
          status: newStatus,
          isAvailable: false,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    } else {
      if (pmoSnap.exists) {
        t.update(pmoRef, {
          status: newStatus,
          isAvailable: isAvail,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } else if (Number(cData.minSpendNaira || 0) >= discount) {
        t.set(pmoRef, {
          id: campaignId,
          campaignId,
          offerId: cData.offerId || campaignId,
          vendorId: cData.vendorId,
          vendorName: cData.vendorName || cData.vendorId,
          title: cData.title || "Meal Voucher",
          pointsCost: Number(cData.pointsCost || 0),
          discountNaira: discount,
          minSpendNaira: Number(cData.minSpendNaira || 0),
          isAvailable: isAvail,
          status: newStatus,
          createdAt: cData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    return { success: true, campaignId, status: newStatus };
  });
}

export const setDemoCashierRole = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  if (!isEmulator) {
    throw new HttpsError(
      "failed-precondition",
      "Demo cashier provisioning is strictly disabled outside the local emulator environment."
    );
  }

  // Deployed callers cannot spoof identity. request.auth.uid is always authoritative.
  const callerUid = request.auth?.uid;
  if (!callerUid && !isEmulator) {
    throw new HttpsError("unauthenticated", "Authentication required to configure cashier role.");
  }

  // Test-only identity override is allowed ONLY when unauthenticated AND strictly in emulator test environment
  const effectiveCallerUid = callerUid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!effectiveCallerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to configure cashier role.");
  }

  const { targetUid, vendorId, branch, cashierName, vendorRole } = request.data || {};
  return await setDemoCashierRoleCore({
    callerUid: effectiveCallerUid,
    uid: targetUid || effectiveCallerUid,
    vendorId,
    branch,
    cashierName,
    vendorRole,
  });
});

export const validateMealVoucherForMerchant = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  // Deployed callers can NEVER override auth.uid. testUid is strictly ignored if !isEmulator or if request.auth is present!
  const cashierUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testUid : null);
  if (!cashierUid) {
    throw new HttpsError("unauthenticated", "Authentication required for merchant terminal.");
  }
  const { voucherCodeOrId, vendorId } = request.data || {};
  return await validateMealVoucherForMerchantCore({ cashierUid, voucherCodeOrId, vendorId });
});

export const redeemMealVoucherMerchant = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  // Deployed callers can NEVER override auth.uid. testUid is strictly ignored if !isEmulator or if request.auth is present!
  const cashierUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testUid : null);
  logger.info(`[REDEEM_CALLABLE] Entry cashierUid=${cashierUid}, authUid=${request.auth?.uid}`);
  if (!cashierUid) {
    throw new HttpsError("unauthenticated", "Authentication required for merchant redemption.");
  }
  const { voucherCodeOrId, vendorId, vendorBranch, billAmountNaira, voucherPin, idempotencyKey } = request.data || {};
  logger.info(`[REDEEM_CALLABLE] Payload: voucherCodeOrId=${voucherCodeOrId}, vendorId=${vendorId}, billAmountNaira=${billAmountNaira}, idem=${idempotencyKey}`);
  return await redeemMealVoucherMerchantCore({
    cashierUid,
    voucherCodeOrId,
    vendorId,
    vendorBranch,
    billAmountNaira,
    voucherPin,
    requirePin: true,
    idempotencyKey,
  });
});

export const reconcileExpiredMealVouchersScheduled = onSchedule(
  {
    schedule: "every 15 minutes",
    timeZone: "Africa/Lagos",
    timeoutSeconds: 300,
  },
  async (event) => {
    logger.info("Executing scheduled expiry reconciliation for meal vouchers...");
    return await reconcileExpiredVouchersCore({});
  }
);

export const migrateCampaignReservations = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to migrate campaign.");
  }
  const { campaignId, workerId, batchSize } = request.data || {};
  return await migrateCampaignReservationsCore({ campaignId, workerId, batchSize });
});

export const reconcileExpiredMealVouchers = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to reconcile expired vouchers.");
  }
  const { campaignId, batchSize } = request.data || {};
  return await reconcileExpiredVouchersCore({ campaignId, batchSize });
});

// =========================================================================
// STAGE 3.1: PUBLIC OFFERS PROJECTION, CAMPAIGN CREATION & VERIFICATION
// =========================================================================

/**
 * Stage 3.1 Vendor Campaign Creation Engine.
 * Dual-writes authoritative campaign to meal_campaigns and sanitized projection
 * to public_meal_offers atomically.
 *
 * Enforces:
 * - Verified vendor owner for targetVendorId OR platform admin authorization
 * - minSpendNaira >= discountNaira
 * - discountNaira > 0
 * - 0 < campaignBudgetNaira <= 200,000 (positive initial budget & MVP cap)
 * - pointsCost >= 0
 * - Public projection isAvailable calculated from: status === 'active' &&
 *   migrationStatus === 'ready' && budget >= discountNaira
 * - Canonical legacy offerId preserved if supplied, else defaults to campaignId
 */
export async function createVendorCampaignCore({
  callerUid,
  targetVendorId,
  title,
  discountNaira,
  minSpendNaira,
  pointsCost = 0,
  campaignBudgetNaira,
  category = "Local Delicacies",
  image = null,
  imageUploadStatus = null,
  offerId,
  vendorName,
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to create campaign.");
  }
  if (!targetVendorId || typeof targetVendorId !== "string" || !targetVendorId.trim()) {
    throw new HttpsError("invalid-argument", "Valid targetVendorId is required.");
  }

  // 1. Authorize Caller: Must be verified vendor owner of target vendor OR platform administrator
  await verifyVendorAuthorizationCore({
    callerUid,
    targetVendorId: targetVendorId.trim(),
    requiredRole: "owner",
  });

  // 2. Validate Inputs
  if (!title || typeof title !== "string" || title.trim().length < 3 || title.trim().length > 100) {
    throw new HttpsError("invalid-argument", "Title must be a string between 3 and 100 characters.");
  }

  const discount = Number(discountNaira);
  if (!Number.isFinite(discount) || discount <= 0) {
    throw new HttpsError("invalid-argument", "discountNaira must be a positive finite number greater than 0.");
  }

  const minSpend = Number(minSpendNaira);
  if (!Number.isFinite(minSpend) || minSpend <= 0) {
    throw new HttpsError("invalid-argument", "minSpendNaira must be a positive finite number.");
  }

  // Mandatory Commercial Invariant: minSpendNaira >= discountNaira
  if (minSpend < discount) {
    throw new HttpsError(
      "invalid-argument",
      `Commercial terms violation: minimum spend (₦${minSpend}) cannot be less than promotional discount (₦${discount}).`
    );
  }

  const budget = Number(campaignBudgetNaira);
  if (!Number.isFinite(budget) || budget <= 0 || budget > 200000) {
    throw new HttpsError(
      "invalid-argument",
      "campaignBudgetNaira must be a positive finite number greater than ₦0 and up to ₦200,000 (MVP cap)."
    );
  }

  const points = Number(pointsCost ?? 0);
  if (!Number.isFinite(points) || points < 0) {
    throw new HttpsError("invalid-argument", "pointsCost must be a non-negative finite integer.");
  }

  // Disallow custom offerId for new campaigns: campaign identity must be server-generated and immutable (offerId === campaignId)
  if (offerId !== undefined && offerId !== null && String(offerId).trim() !== "") {
    throw new HttpsError(
      "invalid-argument",
      "New campaigns cannot specify a custom offerId. Campaign identity is server-generated with offerId === campaignId."
    );
  }

  // 3. Resolve Vendor Name, Branch & Branding Logo
  let resolvedVendorName = vendorName && typeof vendorName === "string" ? vendorName.trim() : null;
  let resolvedBranch = "Main Branch";
  let resolvedVendorLogoUrl = null;
  let resolvedVendorLogoEmoji = "🍗";
  const vDoc = await db.collection("meal_vendors").doc(targetVendorId.trim()).get();
  if (vDoc.exists) {
    const vData = vDoc.data() || {};
    if (!resolvedVendorName && vData.name) {
      resolvedVendorName = vData.name;
    }
    if (Array.isArray(vData.branches) && vData.branches.length > 0) {
      resolvedBranch = vData.branches[0];
    } else if (typeof vData.branch === "string" && vData.branch.trim()) {
      resolvedBranch = vData.branch.trim();
    }
    if (vData.logoUrl) {
      resolvedVendorLogoUrl = vData.logoUrl;
    }
    if (vData.logoEmoji) {
      resolvedVendorLogoEmoji = vData.logoEmoji;
    }
  }
  if (!resolvedVendorName) {
    resolvedVendorName = targetVendorId.trim();
  }

  const allowedCategories = ["Small Chops", "Fast Foods", "Local Delicacies", "Drinks", "Pastries"];
  const cleanCategory =
    typeof category === "string" && allowedCategories.includes(category.trim())
      ? category.trim()
      : typeof category === "string" && category.trim()
        ? category.trim()
        : "Local Delicacies";

  const cleanImage = typeof image === "string" && image.trim() ? image.trim() : null;
  const cleanImageUploadStatus =
    typeof imageUploadStatus === "string" && ["uploading", "synced", "failed", "none"].includes(imageUploadStatus)
      ? imageUploadStatus
      : cleanImage
        ? "synced"
        : "none";

  const campRef = db.collection("meal_campaigns").doc();
  const campaignId = campRef.id;
  const canonicalOfferId = campaignId;

  const pmoRef = db.collection("public_meal_offers").doc(campaignId);

  return await db.runTransaction(async (t) => {
    const campSnap = await t.get(campRef);
    if (campSnap.exists) {
      throw new HttpsError("already-exists", "Generated campaign ID collision. Please retry.");
    }
    const pmoSnap = await t.get(pmoRef);
    if (pmoSnap.exists) {
      throw new HttpsError("already-exists", "Public offer ID collision. Please retry.");
    }

    // Availability calculation: status === 'active' && migrationStatus === 'ready' && budget >= discount
    const isAvailable = budget >= discount;

    const campaignRecord = {
      id: campaignId,
      campaignId: campaignId,
      offerId: canonicalOfferId,
      vendorId: targetVendorId.trim(),
      vendorName: resolvedVendorName,
      vendorLogoUrl: resolvedVendorLogoUrl,
      vendorLogoEmoji: resolvedVendorLogoEmoji,
      branch: resolvedBranch,
      title: title.trim(),
      category: cleanCategory,
      image: cleanImage,
      imageUploadStatus: cleanImageUploadStatus,
      isFeatured: false,
      pointsCost: Math.round(points),
      discountNaira: Math.round(discount),
      minSpendNaira: Math.round(minSpend),
      campaignBudgetNaira: Math.round(budget),
      campaignSpentNaira: 0,
      campaignReservedNaira: 0,
      status: "active",
      migrationStatus: "ready",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    const publicOfferRecord = {
      id: campaignId,
      campaignId: campaignId,
      offerId: canonicalOfferId,
      vendorId: targetVendorId.trim(),
      vendorName: resolvedVendorName,
      vendorLogoUrl: resolvedVendorLogoUrl,
      vendorLogoEmoji: resolvedVendorLogoEmoji,
      branch: resolvedBranch,
      title: title.trim(),
      category: cleanCategory,
      image: cleanImage,
      imageUploadStatus: cleanImageUploadStatus,
      isFeatured: false,
      pointsCost: Math.round(points),
      discountNaira: Math.round(discount),
      minSpendNaira: Math.round(minSpend),
      isAvailable: isAvailable,
      status: "active",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    t.set(campRef, campaignRecord);
    t.set(pmoRef, publicOfferRecord);

    return {
      success: true,
      campaignId,
      offerId: canonicalOfferId,
      vendorId: targetVendorId.trim(),
      vendorName: resolvedVendorName,
      branch: resolvedBranch,
      title: title.trim(),
      category: cleanCategory,
      image: cleanImage,
      imageUploadStatus: cleanImageUploadStatus,
      isFeatured: false,
      pointsCost: Math.round(points),
      discountNaira: Math.round(discount),
      minSpendNaira: Math.round(minSpend),
      campaignBudgetNaira: Math.round(budget),
      isAvailable,
      status: "active",
      migrationStatus: "ready",
    };
  });
}

export const createVendorCampaign = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to create campaign.");
  }
  const {
    targetVendorId,
    vendorId,
    title,
    discountNaira,
    minSpendNaira,
    pointsCost,
    campaignBudgetNaira,
    category,
    image,
    imageUploadStatus,
    offerId,
    vendorName,
  } = request.data || {};
  return await createVendorCampaignCore({
    callerUid,
    targetVendorId: targetVendorId || vendorId,
    title,
    discountNaira,
    minSpendNaira,
    pointsCost,
    campaignBudgetNaira,
    category,
    image,
    imageUploadStatus,
    offerId,
    vendorName,
  });
});

/**
 * Stage 4 Merchant-Funded Dashboard Backend Query.
 *
 * Enforces:
 * - Server-side authentication and role check via verifyVendorAuthorizationCore
 * - Strict multi-tenant isolation (only targetVendorId data is returned)
 * - Authoritative metrics aggregation (allocated budget, consumed spent, reserved, available capacity)
 * - Returns vendor's recent completed redemptions
 */
export async function getMerchantDashboardDataCore({
  callerUid,
  targetVendorId,
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to view merchant dashboard.");
  }
  if (!targetVendorId || typeof targetVendorId !== "string" || !targetVendorId.trim()) {
    throw new HttpsError("invalid-argument", "Valid targetVendorId is required.");
  }

  const vId = targetVendorId.trim();

  // Authorize: cashier, manager, owner, or platform admin
  const authResult = await verifyVendorAuthorizationCore({
    callerUid,
    targetVendorId: vId,
    requiredRole: "cashier",
  });

  // Fetch Vendor Profile
  const vendorSnap = await db.collection("meal_vendors").doc(vId).get();
  const vendorProfile = vendorSnap.exists
    ? { id: vId, ...vendorSnap.data() }
    : { id: vId, name: vId, branch: authResult.vendorBranch || "Main Branch" };

  // Fetch Campaigns for this vendor (Tenant Isolation)
  const campsSnap = await db.collection("meal_campaigns")
    .where("vendorId", "==", vId)
    .get();

  let totalAllocatedBudgetNaira = 0;
  let totalSpentBudgetNaira = 0;
  let totalReservedBudgetNaira = 0;
  let totalAvailableCapacityNaira = 0;
  let activeCampaignsCount = 0;
  let pausedCampaignsCount = 0;
  let endedCampaignsCount = 0;
  let haltedCampaignsCount = 0;

  const campaigns = campsSnap.docs.map((docSnap) => {
    const cData = docSnap.data();
    const budget = Number(cData.campaignBudgetNaira || 0);
    const spent = Number(cData.campaignSpentNaira || 0);
    const reserved = Number(cData.campaignReservedNaira || 0);
    const discount = Number(cData.discountNaira || 0);
    const minSpend = Number(cData.minSpendNaira || 0);
    const pointsCost = Number(cData.pointsCost || 0);
    const committed = spent + reserved;
    const availableCapacity = Math.max(0, budget - committed);
    const status = cData.status || "active";

    totalAllocatedBudgetNaira += budget;
    totalSpentBudgetNaira += spent;
    totalReservedBudgetNaira += reserved;
    totalAvailableCapacityNaira += availableCapacity;

    if (status === "active") activeCampaignsCount++;
    else if (status === "paused") pausedCampaignsCount++;
    else if (status === "ended") endedCampaignsCount++;
    else if (status === "emergency_halt") haltedCampaignsCount++;

    return {
      id: docSnap.id,
      campaignId: docSnap.id,
      offerId: cData.offerId || docSnap.id,
      vendorId: cData.vendorId,
      vendorName: cData.vendorName || vendorProfile.name,
      branch: cData.branch || vendorProfile.branch || "Main Branch",
      title: cData.title || "Meal Discount Offer",
      category: cData.category || "Local Delicacies",
      image: cData.image || null,
      imageUploadStatus: cData.imageUploadStatus || (cData.image ? "synced" : "none"),
      isFeatured: Boolean(cData.isFeatured),
      pointsCost,
      discountNaira: discount,
      minSpendNaira: minSpend,
      campaignBudgetNaira: budget,
      campaignSpentNaira: spent,
      campaignReservedNaira: reserved,
      committedExposureNaira: committed,
      availableCapacityNaira: availableCapacity,
      isAvailable: status === "active" && cData.migrationStatus === "ready" && availableCapacity >= discount,
      status,
      migrationStatus: cData.migrationStatus || "ready",
      createdAt: cData.createdAt?.toDate ? cData.createdAt.toDate().toISOString() : cData.createdAt,
      updatedAt: cData.updatedAt?.toDate ? cData.updatedAt.toDate().toISOString() : cData.updatedAt,
    };
  });

  // Fetch Recent Completed Redemptions for this vendor (Tenant Isolation)
  let recentRedemptions = [];
  try {
    const redSnap = await db.collection("meal_redemptions")
      .where("vendorId", "==", vId)
      .orderBy("redeemedAt", "desc")
      .limit(50)
      .get();

    recentRedemptions = redSnap.docs.map((docSnap) => {
      const rData = docSnap.data();
      return {
        id: docSnap.id,
        redemptionReference: rData.redemptionReference || docSnap.id,
        voucherCode: rData.voucherCode,
        campaignId: rData.campaignId,
        offerId: rData.offerId,
        cashierUid: rData.cashierUid,
        cashierName: rData.cashierName || "Cashier",
        vendorBranch: rData.vendorBranch,
        billAmountNaira: Number(rData.billAmountNaira || 0),
        discountNaira: Number(rData.discountNaira || 0),
        finalPayableNaira: Number(rData.finalPayableNaira || 0),
        status: rData.status || "completed",
        redeemedAt: rData.redeemedAt?.toDate ? rData.redeemedAt.toDate().toISOString() : rData.redeemedAt,
      };
    });
  } catch (err) {
    const fallbackRedSnap = await db.collection("meal_redemptions")
      .where("vendorId", "==", vId)
      .get();
    recentRedemptions = fallbackRedSnap.docs
      .map((docSnap) => {
        const rData = docSnap.data();
        const dateMs = rData.redeemedAt?.toMillis ? rData.redeemedAt.toMillis() : new Date(rData.redeemedAt || 0).getTime();
        return {
          id: docSnap.id,
          redemptionReference: rData.redemptionReference || docSnap.id,
          voucherCode: rData.voucherCode,
          campaignId: rData.campaignId,
          offerId: rData.offerId,
          cashierUid: rData.cashierUid,
          cashierName: rData.cashierName || "Cashier",
          vendorBranch: rData.vendorBranch,
          billAmountNaira: Number(rData.billAmountNaira || 0),
          discountNaira: Number(rData.discountNaira || 0),
          finalPayableNaira: Number(rData.finalPayableNaira || 0),
          status: rData.status || "completed",
          redeemedAt: rData.redeemedAt?.toDate ? rData.redeemedAt.toDate().toISOString() : rData.redeemedAt,
          _dateMs: dateMs,
        };
      })
      .sort((a, b) => b._dateMs - a._dateMs)
      .slice(0, 50);
  }

  const totalGrossBillAmountNaira = recentRedemptions.reduce((acc, r) => acc + r.billAmountNaira, 0);
  const totalMerchantRevenueNaira = recentRedemptions.reduce((acc, r) => acc + r.finalPayableNaira, 0);

  return {
    success: true,
    callerRole: authResult.vendorRole,
    isAdmin: authResult.isAdmin,
    vendor: vendorProfile,
    summary: {
      totalCampaigns: campaigns.length,
      activeCampaigns: activeCampaignsCount,
      pausedCampaigns: pausedCampaignsCount,
      endedCampaigns: endedCampaignsCount,
      haltedCampaigns: haltedCampaignsCount,
      totalAllocatedBudgetNaira,
      totalSpentBudgetNaira,
      totalReservedBudgetNaira,
      totalAvailableCapacityNaira,
      totalRedemptionsCount: recentRedemptions.length,
      totalGrossBillAmountNaira,
      totalMerchantRevenueNaira,
    },
    metrics: {
      totalCampaigns: campaigns.length,
      activeCampaigns: activeCampaignsCount,
      pausedCampaigns: pausedCampaignsCount,
      endedCampaigns: endedCampaignsCount,
      haltedCampaigns: haltedCampaignsCount,
      totalAllocatedBudgetNaira,
      totalSpentBudgetNaira,
      totalReservedBudgetNaira,
      totalAvailableCapacityNaira,
      totalRedemptionsCount: recentRedemptions.length,
      totalGrossBillAmountNaira,
      totalMerchantRevenueNaira,
    },
    campaigns,
    recentRedemptions,
  };
}

export const getMerchantDashboardData = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to view merchant dashboard.");
  }
  const { targetVendorId } = request.data || {};
  return await getMerchantDashboardDataCore({ callerUid, targetVendorId });
});

/**
 * Stage 4 Merchant Campaign Status Transition Core.
 *
 * Enforces:
 * - Role check: requires 'manager' or 'owner' role on targetVendorId
 * - Allowed merchant transitions: 'active' <-> 'paused', and ('active'|'paused') -> 'ended'
 * - Inviolability: strictly blocks setting or clearing 'emergency_halt'
 * - Atomically synchronizes public_meal_offers projection availability
 */
export async function updateMerchantCampaignStatusCore({
  callerUid,
  campaignId,
  newStatus,
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to update campaign status.");
  }
  if (!campaignId || typeof campaignId !== "string" || !campaignId.trim()) {
    throw new HttpsError("invalid-argument", "Valid campaignId is required.");
  }

  const allowedMerchantStatuses = ["active", "paused", "ended"];
  if (newStatus === "emergency_halt") {
    throw new HttpsError(
      "invalid-argument",
      "Merchants cannot assert emergency administrative halt. This status is reserved for system administrators."
    );
  }
  if (!allowedMerchantStatuses.includes(newStatus)) {
    throw new HttpsError(
      "invalid-argument",
      `Invalid status: must be one of ${allowedMerchantStatuses.join(", ")}.`
    );
  }

  const campRef = db.collection("meal_campaigns").doc(campaignId.trim());

  return await db.runTransaction(async (t) => {
    const cSnap = await t.get(campRef);
    if (!cSnap.exists) {
      throw new HttpsError("not-found", "Campaign not found.");
    }
    const cData = cSnap.data();

    // Verify Authorization: caller must be manager, owner, or admin for this specific vendor
    await verifyVendorAuthorizationCore({
      callerUid,
      targetVendorId: cData.vendorId,
      requiredRole: "manager",
    });

    // Inviolability check: If campaign is under emergency_halt, merchant cannot modify it!
    if (cData.status === "emergency_halt") {
      throw new HttpsError(
        "failed-precondition",
        "Campaign is under emergency administrative halt and cannot be modified by merchant. Contact platform administration."
      );
    }

    const pmoRef = db.collection("public_meal_offers").doc(campaignId.trim());
    const pmoSnap = await t.get(pmoRef);
    const qRef = db.collection("quarantined_meal_campaigns").doc(campaignId.trim());
    const qSnap = await t.get(qRef);

    t.update(campRef, {
      status: newStatus,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const currentSpent = Number(cData.campaignSpentNaira || 0);
    const currentReserved = Number(cData.campaignReservedNaira || 0);
    const budget = Number(cData.campaignBudgetNaira || 0);
    const availableCap = budget - (currentSpent + currentReserved);
    const discount = Number(cData.discountNaira || 0);

    // Public offer recalculation: only available if active, ready, not quarantined, and has capacity
    const isAvail =
      newStatus === "active" &&
      cData.migrationStatus === "ready" &&
      !qSnap.exists &&
      availableCap >= discount;

    if (pmoSnap.exists) {
      t.update(pmoRef, {
        status: newStatus,
        isAvailable: isAvail,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    return {
      success: true,
      campaignId: campaignId.trim(),
      vendorId: cData.vendorId,
      previousStatus: cData.status,
      status: newStatus,
      isAvailable: isAvail,
    };
  });
}

export const updateMerchantCampaignStatus = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to update campaign status.");
  }
  const { campaignId, newStatus } = request.data || {};
  return await updateMerchantCampaignStatusCore({
    callerUid,
    campaignId,
    newStatus,
  });
});

/**
 * Stage 4 Merchant Campaign Budget Top-up onCall wrapper.
 */
export const updateMerchantCampaignBudget = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to update campaign budget.");
  }
  const { campaignId, newBudgetNaira } = request.data || {};
  return await updateCampaignBudgetCore({
    callerUid,
    campaignId,
    newBudgetNaira,
  });
});

/**
 * Stage 4 Admin Candidate Lookup: Checks whether an email (or canonical alias)
 * already belongs to a PayWaka user so admin provisioning locks the password input
 * and reconciles merchant access onto the existing account seamlessly.
 */
export async function adminLookupMerchantCandidateCore({ callerUid, email }) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required for admin lookup.");
  }
  const adminSnap = await db.collection("users").doc(callerUid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Caller profile not found.");
  }
  const adminData = adminSnap.data() || {};
  const isAdmin = adminData.role === "admin" || adminData.isAdmin === true;
  if (!isAdmin) {
    throw new HttpsError("permission-denied", "Only platform administrators can look up merchant candidates.");
  }

  const rawEmail = String(email || "").trim();
  const emailCheck = validateAndCanonicalizeEmail(rawEmail);
  if (!emailCheck.valid) {
    return {
      exists: false,
      validEmail: false,
      errorCode: emailCheck.code,
      message: emailCheck.message,
    };
  }

  const canonicalHash = computeCanonicalEmailHash(emailCheck.canonicalEmail);
  let matchedUid = null;
  let authUser = null;
  let existingUserDoc = null;

  // 1. Check Firebase Auth (normalized and canonical)
  try {
    authUser = await admin.auth().getUserByEmail(emailCheck.normalizedEmail);
    matchedUid = authUser.uid;
  } catch (err) {
    if (err?.code !== "auth/user-not-found") {
      logger.warn("[AdminLookup] Auth lookup notice:", err?.message || err);
    }
  }

  if (!matchedUid && emailCheck.canonicalEmail !== emailCheck.normalizedEmail) {
    try {
      authUser = await admin.auth().getUserByEmail(emailCheck.canonicalEmail);
      matchedUid = authUser.uid;
    } catch {
      // Ignore if canonical alias has no Auth record
    }
  }

  // 2. Check unique_emails canonical lock
  if (!matchedUid) {
    const lockSnap = await db.collection("unique_emails").doc(canonicalHash).get();
    if (lockSnap.exists && lockSnap.data()?.uid) {
      matchedUid = lockSnap.data().uid;
    }
  }

  // 3. Fallback scan across users collection
  if (!matchedUid) {
    const [canonSnap, userEmailSnap, emailSnap] = await Promise.all([
      db.collection("users").where("canonicalEmail", "==", emailCheck.canonicalEmail).limit(1).get(),
      db.collection("users").where("userEmail", "==", emailCheck.normalizedEmail).limit(1).get(),
      db.collection("users").where("email", "==", emailCheck.canonicalEmail).limit(1).get(),
    ]);
    const hit = canonSnap.docs[0] || userEmailSnap.docs[0] || emailSnap.docs[0] || null;
    if (hit) {
      matchedUid = hit.id;
      existingUserDoc = hit.data() || {};
    }
  }

  if (!matchedUid) {
    return {
      exists: false,
      validEmail: true,
      normalizedEmail: emailCheck.normalizedEmail,
      canonicalEmail: emailCheck.canonicalEmail,
    };
  }

  if (!existingUserDoc) {
    const userSnap = await db.collection("users").doc(matchedUid).get().catch(() => null);
    existingUserDoc = userSnap?.exists ? userSnap.data() || {} : {};
  }
  if (!authUser) {
    authUser = await admin.auth().getUser(matchedUid).catch(() => null);
  }

  const fullNameFromDoc = `${existingUserDoc?.firstName || ""} ${existingUserDoc?.lastName || ""}`.trim();
  return {
    exists: true,
    validEmail: true,
    uid: matchedUid,
    email: existingUserDoc?.userEmail || authUser?.email || emailCheck.normalizedEmail,
    canonicalEmail: emailCheck.canonicalEmail,
    displayName:
      existingUserDoc?.cashierName ||
      existingUserDoc?.userName ||
      fullNameFromDoc ||
      authUser?.displayName ||
      "",
    firstName: existingUserDoc?.firstName || "",
    lastName: existingUserDoc?.lastName || "",
    userPhone: existingUserDoc?.userPhone || authUser?.phoneNumber || "",
    currentRole: existingUserDoc?.role || "user",
    isVendor: existingUserDoc?.role === "vendor" || existingUserDoc?.isVendor === true,
    currentVendorId: existingUserDoc?.vendorId || null,
    currentVendorRole: existingUserDoc?.vendorRole || null,
    currentVendorBranch: existingUserDoc?.vendorBranch || null,
    hasWallet: Boolean(existingUserDoc?.accountNumber || existingUserDoc?.accountReference),
    accountNumber: existingUserDoc?.accountNumber || null,
    bankName: existingUserDoc?.bankName || null,
  };
}

export const adminLookupMerchantCandidate = onCall({ cors: true }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid =
    request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const { email } = request.data || {};
  return await adminLookupMerchantCandidateCore({ callerUid, email });
});

/**
 * Stage 4 Admin Provisioning Core: Reconciles merchant privileges onto an existing user
 * (without altering their password or wallet) OR creates a dual Customer+Wallet + Merchant account.
 * Restricted strictly to platform administrators (role === 'admin' || isAdmin === true).
 */
export async function adminProvisionVendorUserCore({
  callerUid,
  email,
  password,
  fullName,
  phone,
  targetVendorId,
  vendorRole = "cashier",
  vendorBranch = "Main Branch",
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required for admin provisioning.");
  }
  const adminSnap = await db.collection("users").doc(callerUid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Caller profile not found.");
  }
  const adminData = adminSnap.data() || {};
  const isAdmin = adminData.role === "admin" || adminData.isAdmin === true;
  if (!isAdmin) {
    throw new HttpsError("permission-denied", "Only platform administrators can provision vendor users.");
  }

  const emailCheck = validateAndCanonicalizeEmail(String(email || "").trim());
  if (!emailCheck.valid) {
    throw new HttpsError("invalid-argument", emailCheck.message, { code: emailCheck.code });
  }
  if (!targetVendorId || typeof targetVendorId !== "string" || !targetVendorId.trim()) {
    throw new HttpsError("invalid-argument", "Valid targetVendorId is required.");
  }

  const cleanRole = ["owner", "manager", "cashier"].includes(vendorRole) ? vendorRole : "cashier";
  const cleanVendorId = targetVendorId.trim();
  const cleanBranch = vendorBranch?.trim() || "Main Branch";
  const cleanName = fullName?.trim() || "Store Staff";
  const nameParts = cleanName.split(/\s+/).filter(Boolean);
  const derivedFirstName = nameParts[0] || "PayWaka";
  const derivedLastName = nameParts.slice(1).join(" ") || "Merchant";
  const cleanPhone = typeof phone === "string" && phone.trim() ? phone.trim() : "";
  const canonicalHash = computeCanonicalEmailHash(emailCheck.canonicalEmail);

  // Check if vendor exists in meal_vendors (or auto-create stub if requested)
  const vendorRef = db.collection("meal_vendors").doc(cleanVendorId);
  const vendorDoc = await vendorRef.get();
  if (!vendorDoc.exists) {
    await vendorRef.set({
      id: cleanVendorId,
      name: cleanVendorId,
      branches: [cleanBranch],
      isActive: true,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  // Locate existing user across Auth, unique_emails, and users collection
  let authUser = null;
  let isExistingUser = false;
  try {
    authUser = await admin.auth().getUserByEmail(emailCheck.normalizedEmail);
    isExistingUser = true;
  } catch (err) {
    if (err?.code !== "auth/user-not-found") {
      throw new HttpsError("internal", `Auth lookup failed: ${err.message}`);
    }
  }

  if (!authUser && emailCheck.canonicalEmail !== emailCheck.normalizedEmail) {
    try {
      authUser = await admin.auth().getUserByEmail(emailCheck.canonicalEmail);
      isExistingUser = true;
    } catch {
      // Ignore if canonical alias has no Auth record
    }
  }

  if (!authUser) {
    const lockSnap = await db.collection("unique_emails").doc(canonicalHash).get();
    if (lockSnap.exists && lockSnap.data()?.uid) {
      authUser = await admin.auth().getUser(lockSnap.data().uid).catch(() => null);
      if (authUser) isExistingUser = true;
    }
  }

  if (isExistingUser && authUser) {
    // Existing User Sync: preserve password & existing credentials; only backfill missing metadata
    const authUpdates = {};
    if (!authUser.displayName && cleanName) authUpdates.displayName = cleanName;
    if (!authUser.emailVerified) authUpdates.emailVerified = true;
    if (Object.keys(authUpdates).length > 0) {
      await admin.auth().updateUser(authUser.uid, authUpdates).catch((uErr) => {
        logger.warn("[ProvisionSync] Non-fatal Auth metadata sync notice:", uErr?.message || uErr);
      });
    }
  } else {
    // Brand-New User: password required, verified for immediate Customer & Merchant sign-in
    if (!password || typeof password !== "string" || password.length < 6) {
      throw new HttpsError("invalid-argument", "Password must be at least 6 characters long for new merchant users.");
    }
    try {
      authUser = await admin.auth().createUser({
        email: emailCheck.normalizedEmail,
        password,
        displayName: cleanName,
        emailVerified: true,
      });
    } catch (createErr) {
      throw new HttpsError("internal", `Auth creation failed: ${createErr.message}`);
    }
  }

  const userRef = db.collection("users").doc(authUser.uid);
  const existingSnap = await userRef.get();
  const existingData = existingSnap.exists ? existingSnap.data() || {} : {};

  const finalFirstName = existingData.firstName || derivedFirstName;
  const finalLastName = existingData.lastName || derivedLastName;
  const finalPhone = existingData.userPhone || cleanPhone || authUser.phoneNumber || "08000000000";
  const finalEmail = existingData.userEmail || authUser.email || emailCheck.normalizedEmail;
  const preserveAdminRole = existingData.role === "admin" || existingData.isAdmin === true;
  const resolvedRole = preserveAdminRole ? "admin" : "vendor";
  const referralCode = existingData.referralCode || (await getUniqueCode());

  // Claim canonical email lock cleanly
  await db.collection("unique_emails").doc(canonicalHash).set(
    {
      uid: authUser.uid,
      canonicalEmail: emailCheck.canonicalEmail,
      rawEmail: finalEmail.toLowerCase(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  // Merge/write authoritative dual Customer + Merchant profile (preserving balances & security fields)
  const profileUpdates = {
    uid: authUser.uid,
    firstName: finalFirstName,
    lastName: finalLastName,
    userEmail: finalEmail.toLowerCase(),
    canonicalEmail: emailCheck.canonicalEmail,
    canonicalEmailHash: canonicalHash,
    userName: existingData.userName || cleanName,
    cashierName: cleanName,
    userPhone: finalPhone,
    role: resolvedRole,
    isVendor: true,
    vendorId: cleanVendorId,
    vendorRole: cleanRole,
    vendorBranch: cleanBranch,
    referralCode,
    referralHandled: true,
    skipTriggerWalletProvision: true,
    isProvisionedByAdmin: true,
    provisionedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  if (!existingSnap.exists) {
    Object.assign(profileUpdates, {
      refferalsCount: 0,
      streak: 0,
      points: 0,
      twoFactor: false,
      marketingOptIn: true,
      notificationsEnabled: true,
      termsAccepted: true,
      privacyAccepted: true,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  await userRef.set(profileUpdates, { merge: true });

  // Ensure standard customer preferences & achievements exist
  await Promise.allSettled([
    userRef.collection("preferences").doc(authUser.uid).set(
      {
        email: true,
        push: true,
        sms: false,
        marketing: true,
        surveys: true,
        rewards: true,
        loginAlerts: false,
        sessionTimeout: null,
      },
      { merge: true },
    ),
    userRef.collection("achievements").doc("stats").set(
      {
        firstSurvey: 0,
        pointsEarned: 0,
        billPayer: 0,
        referralMaster: 0,
      },
      { merge: true },
    ),
  ]);

  // Provision Flutterwave Wallet & Virtual Account if user doesn't have one yet
  let walletProvisioned = Boolean(existingData.accountNumber || existingData.accountReference);
  let resolvedAccountNumber = existingData.accountNumber || null;

  if (!walletProvisioned && finalEmail && finalPhone && finalFirstName && finalLastName) {
    try {
      const walletRes = await createWallet(
        finalEmail,
        finalPhone,
        finalFirstName,
        finalLastName,
        "NG",
        authUser.uid,
      );
      if (walletRes && walletRes.status === "success") {
        walletProvisioned = true;
        if (walletRes.accountNumber) {
          resolvedAccountNumber = walletRes.accountNumber;
        } else if (walletRes.accountReference) {
          const vaRes = await createVirtualAccount(walletRes.accountReference, authUser.uid);
          if (vaRes?.accountNumber) {
            resolvedAccountNumber = vaRes.accountNumber;
          }
        }
      }
    } catch (walletErr) {
      logger.warn(
        `[ProvisionDual] Non-fatal wallet provisioning notice for ${authUser.uid}:`,
        walletErr?.message || walletErr,
      );
    }
  }

  return {
    success: true,
    uid: authUser.uid,
    email: finalEmail.toLowerCase(),
    isExistingUser,
    passwordChanged: !isExistingUser,
    walletProvisioned,
    accountNumber: resolvedAccountNumber,
    vendorId: cleanVendorId,
    vendorRole: cleanRole,
    vendorBranch: cleanBranch,
    cashierName: cleanName,
  };
}

export const adminProvisionVendorUser = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required for admin provisioning.");
  }
  const { email, password, fullName, phone, targetVendorId, vendorRole, vendorBranch } = request.data || {};
  return await adminProvisionVendorUserCore({
    callerUid,
    email,
    password,
    fullName,
    phone,
    targetVendorId,
    vendorRole,
    vendorBranch,
  });
});

/**
 * Stage 4 Admin Store Entity Registration Core: Creates or updates meal_vendors/{slug}.
 * Restricted strictly to platform administrators (role === 'admin' || isAdmin === true).
 */
export async function adminRegisterVendorStoreCore({
  callerUid,
  name,
  slug,
  branches,
  logoEmoji = "🍗",
  contactEmail = null,
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required for store registration.");
  }

  const adminSnap = await db.collection("users").doc(callerUid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Caller profile not found.");
  }
  const adminData = adminSnap.data() || {};
  const isAdmin = adminData.role === "admin" || adminData.isAdmin === true;
  if (!isAdmin) {
    throw new HttpsError("permission-denied", "Only platform administrators can register vendor stores.");
  }

  const cleanName = typeof name === "string" ? name.trim() : "";
  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new HttpsError("invalid-argument", "Store name must be between 2 and 100 characters.");
  }

  const rawSlug = typeof slug === "string" && slug.trim() ? slug.trim() : cleanName;
  const cleanSlug = rawSlug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

  if (!cleanSlug) {
    throw new HttpsError("invalid-argument", "A valid store ID slug is required.");
  }

  let cleanBranches = ["Main Branch"];
  if (Array.isArray(branches)) {
    const filtered = branches.map((b) => String(b).trim()).filter(Boolean);
    if (filtered.length > 0) cleanBranches = filtered;
  } else if (typeof branches === "string" && branches.trim()) {
    const filtered = branches
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    if (filtered.length > 0) cleanBranches = filtered;
  }

  const cleanEmoji = typeof logoEmoji === "string" && logoEmoji.trim() ? logoEmoji.trim() : "🍗";
  const cleanEmail = typeof contactEmail === "string" && contactEmail.trim() ? contactEmail.trim().toLowerCase() : null;

  const vendorRef = db.collection("meal_vendors").doc(cleanSlug);
  const existingSnap = await vendorRef.get();

  const payload = {
    id: cleanSlug,
    name: cleanName,
    branches: cleanBranches,
    logoEmoji: cleanEmoji,
    contactEmail: cleanEmail,
    isActive: true,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  if (!existingSnap.exists) {
    payload.createdAt = admin.firestore.FieldValue.serverTimestamp();
  }

  await vendorRef.set(payload, { merge: true });

  return {
    success: true,
    vendorId: cleanSlug,
    name: cleanName,
    branches: cleanBranches,
    logoEmoji: cleanEmoji,
    contactEmail: cleanEmail,
  };
}

export const adminRegisterVendorStore = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required for store registration.");
  }
  const { name, slug, branches, logoEmoji, contactEmail } = request.data || {};
  return await adminRegisterVendorStoreCore({
    callerUid,
    name,
    slug,
    branches,
    logoEmoji,
    contactEmail,
  });
});

/**
 * Update Vendor Profile (Logo, Banner, Description)
 * Restricted to Owner of the target vendor or Admin.
 */
export async function updateVendorProfileCore({
  callerUid,
  targetVendorId,
  logoUrl,
  bannerUrl,
  description,
  address,
  phone,
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to update vendor profile.");
  }
  if (!targetVendorId || typeof targetVendorId !== "string" || !targetVendorId.trim()) {
    throw new HttpsError("invalid-argument", "Valid targetVendorId is required.");
  }

  const vId = targetVendorId.trim();

  // Requires 'owner' role on target vendor or platform admin
  await verifyVendorAuthorizationCore({
    callerUid,
    targetVendorId: vId,
    requiredRole: "owner",
  });

  const vendorRef = db.collection("meal_vendors").doc(vId);
  const vSnap = await vendorRef.get();
  if (!vSnap.exists) {
    throw new HttpsError("not-found", "Vendor not found.");
  }

  const updateData = {
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (logoUrl !== undefined) updateData.logoUrl = logoUrl;
  if (bannerUrl !== undefined) updateData.bannerUrl = bannerUrl;
  if (description !== undefined) updateData.description = description;
  if (address !== undefined) updateData.address = address;
  if (phone !== undefined) updateData.phone = phone;

  await vendorRef.set(updateData, { merge: true });

  // Propagate updated store logoUrl to existing campaigns and public offers
  if (logoUrl !== undefined) {
    try {
      const [campsSnap, offersSnap] = await Promise.all([
        db.collection("meal_campaigns").where("vendorId", "==", vId).get(),
        db.collection("public_meal_offers").where("vendorId", "==", vId).get(),
      ]);

      const refsToUpdate = [...campsSnap.docs.map((d) => d.ref), ...offersSnap.docs.map((d) => d.ref)];
      for (let i = 0; i < refsToUpdate.length; i += 400) {
        const batch = db.batch();
        const chunk = refsToUpdate.slice(i, i + 400);
        for (const ref of chunk) {
          batch.update(ref, {
            vendorLogoUrl: logoUrl,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch (propErr) {
      logger.warn("Non-fatal error cascading vendorLogoUrl to offers/campaigns:", propErr);
    }
  }

  return {
    success: true,
    vendorId: vId,
    ...updateData,
  };
}

export const updateVendorProfile = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to update vendor profile.");
  }
  const { targetVendorId, logoUrl, bannerUrl, description, address, phone } = request.data || {};
  return await updateVendorProfileCore({
    callerUid,
    targetVendorId,
    logoUrl,
    bannerUrl,
    description,
    address,
    phone,
  });
});

/**
 * Reconcile or Retry Campaign Image Upload (Background Upload Reconciliation Engine).
 * Updates both meal_campaigns/{campaignId} and public_meal_offers/{campaignId}.
 */
export async function updateVendorCampaignImageCore({
  callerUid,
  campaignId,
  imageUrl,
  imageUploadStatus = "synced",
}) {
  try {
    if (!callerUid) {
      throw new HttpsError("unauthenticated", "Authentication required to update campaign image.");
    }
    if (!campaignId || typeof campaignId !== "string" || !campaignId.trim()) {
      throw new HttpsError("invalid-argument", "Valid campaignId is required.");
    }

    const cleanId = campaignId.trim();
    const campRef = db.collection("meal_campaigns").doc(cleanId);
    const campSnap = await campRef.get();
    if (!campSnap.exists) {
      throw new HttpsError("not-found", "Campaign not found.");
    }
    const campData = campSnap.data() || {};

    // Require manager/owner of the campaign's vendor or platform admin
    await verifyVendorAuthorizationCore({
      callerUid,
      targetVendorId: campData.vendorId,
      requiredRole: "manager",
    });

    const cleanImage = typeof imageUrl === "string" && imageUrl.trim() ? imageUrl.trim() : null;
    const cleanStatus = ["uploading", "synced", "failed", "none"].includes(imageUploadStatus)
      ? imageUploadStatus
      : cleanImage
        ? "synced"
        : "none";

    await campRef.update({
      image: cleanImage,
      imageUploadStatus: cleanStatus,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const pmoRef = db.collection("public_meal_offers").doc(cleanId);
    const pmoSnap = await pmoRef.get();
    if (pmoSnap.exists) {
      await pmoRef.update({
        image: cleanImage,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    return {
      success: true,
      campaignId: cleanId,
      vendorId: campData.vendorId,
      image: cleanImage,
      imageUploadStatus: cleanStatus,
    };
  } catch (err) {
    logger.error("updateVendorCampaignImageCore error:", {
      callerUid,
      campaignId,
      error: err?.message || String(err),
      stack: err?.stack || null,
    });

    // Write diagnostic failure audit log so engineer can inspect backend failure reasons
    try {
      await db.collection("admin_audit_logs").add({
        action: "CAMPAIGN_IMAGE_UPDATE_FAILED",
        callerUid: callerUid || null,
        campaignId: campaignId || null,
        imageUrl: typeof imageUrl === "string" ? imageUrl.slice(0, 500) : null,
        errorMessage: err?.message || String(err),
        errorCode: err?.code || "internal",
        errorStack: err?.stack || null,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (auditErr) {
      logger.error("Failed to write to admin_audit_logs:", auditErr);
    }

    if (err instanceof HttpsError) {
      throw err;
    }
    throw new HttpsError("internal", err?.message || "Internal error updating campaign image.");
  }
}

export const updateVendorCampaignImage = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to update campaign image.");
  }
  const { campaignId, imageUrl, imageUploadStatus } = request.data || {};
  return await updateVendorCampaignImageCore({
    callerUid,
    campaignId,
    imageUrl,
    imageUploadStatus,
  });
});

/**
 * Admin Featured Campaign Promotion Engine.
 * Allows platform administrators ONLY (role === 'admin' || isAdmin === true)
 * to promote or unpromote a campaign for the Featured Partner spotlight section.
 */
export async function adminSetCampaignFeaturedCore({
  callerUid,
  campaignId,
  isFeatured,
}) {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to promote featured campaign.");
  }
  if (!campaignId || typeof campaignId !== "string" || !campaignId.trim()) {
    throw new HttpsError("invalid-argument", "Valid campaignId is required.");
  }

  const adminSnap = await db.collection("users").doc(callerUid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Caller profile not found.");
  }
  const adminData = adminSnap.data() || {};
  const isAdmin = adminData.role === "admin" || adminData.isAdmin === true;
  if (!isAdmin) {
    throw new HttpsError("permission-denied", "Only platform administrators can promote featured partner campaigns.");
  }

  const targetId = campaignId.trim();
  const featuredFlag = Boolean(isFeatured);

  // If setting isFeatured=true, clear isFeatured on any other campaigns so the admin's choice is the single Featured Partner
  if (featuredFlag) {
    const prevFeaturedCamps = await db.collection("meal_campaigns").where("isFeatured", "==", true).get();
    for (const docSnap of prevFeaturedCamps.docs) {
      if (docSnap.id !== targetId) {
        await docSnap.ref.update({ isFeatured: false, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        const pRef = db.collection("public_meal_offers").doc(docSnap.id);
        const pSnap = await pRef.get();
        if (pSnap.exists) {
          await pRef.update({ isFeatured: false, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        }
      }
    }
  }

  const campRef = db.collection("meal_campaigns").doc(targetId);
  const campSnap = await campRef.get();
  if (!campSnap.exists) {
    throw new HttpsError("not-found", "Campaign not found.");
  }

  await campRef.update({
    isFeatured: featuredFlag,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const pmoRef = db.collection("public_meal_offers").doc(targetId);
  const pmoSnap = await pmoRef.get();
  if (pmoSnap.exists) {
    await pmoRef.update({
      isFeatured: featuredFlag,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  return {
    success: true,
    campaignId: targetId,
    isFeatured: featuredFlag,
  };
}

export const adminSetCampaignFeatured = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const callerUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testCallerUid : null);
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to promote featured campaign.");
  }
  const { campaignId, isFeatured } = request.data || {};
  return await adminSetCampaignFeaturedCore({
    callerUid,
    campaignId,
    isFeatured,
  });
});



/**
 * Stage 3.1 Bounded, Resumable Public Projection Backfill Engine.
 *
 * Enforces:
 * - Admin authorization verified against users/{uid}
 * - Bounded pagination with continuation cursor
 * - Deterministic whole-collection identity collision detection
 * - Bilateral quarantine of all colliding campaigns & immediate projection deletion
 * - Fail-closed schema validation: rejects invalid terms (minSpend < discount, budget > 200k, negative numbers)
 * - Safe repeatability: meal_campaigns documents remain strictly UNMUTATED
 */
export async function backfillPublicMealOffersCore({
  adminUid,
  pageSize = 50,
  startAfterCampaignId = null,
}) {
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required for backfill.");
  }

  // 1. Authorize Administrator
  const adminSnap = await db.collection("users").doc(adminUid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Admin user profile not found.");
  }
  const aData = adminSnap.data() || {};
  if (aData.role !== "admin" && aData.isAdmin !== true) {
    throw new HttpsError("permission-denied", "Unauthorized: System administrator privilege required for backfill.");
  }

  const safePageSize = Math.min(Math.max(Number(pageSize) || 50, 1), 100);

  // 2. Deterministic Whole-Collection Identity Collision Detection
  // Reads lightweight select("offerId") across all campaigns to find cross-campaign identity collisions
  const allCampsSnap = await db.collection("meal_campaigns").select("offerId").get();
  const offerIdToCampIds = new Map();
  const allCampDocIds = new Set();

  for (const doc of allCampsSnap.docs) {
    allCampDocIds.add(doc.id);
    const data = doc.data() || {};
    const effectiveOfferId = data.offerId || doc.id;
    if (!offerIdToCampIds.has(effectiveOfferId)) {
      offerIdToCampIds.set(effectiveOfferId, []);
    }
    offerIdToCampIds.get(effectiveOfferId).push(doc.id);
  }

  const collidingCampaignIds = new Set();
  for (const [offId, campIds] of offerIdToCampIds.entries()) {
    if (campIds.length > 1) {
      // Multiple campaigns share this canonical offerId!
      for (const cid of campIds) {
        collidingCampaignIds.add(cid);
      }
    }
    // Document ID vs offerId collision: if offId equals another campaign's doc.id
    if (allCampDocIds.has(offId)) {
      for (const cid of campIds) {
        if (cid !== offId) {
          collidingCampaignIds.add(cid);
          collidingCampaignIds.add(offId);
        }
      }
    }
  }

  // 3. Query Bounded Page of Campaigns
  let q = db.collection("meal_campaigns").orderBy(admin.firestore.FieldPath.documentId()).limit(safePageSize);
  if (startAfterCampaignId && typeof startAfterCampaignId === "string") {
    q = q.startAfter(startAfterCampaignId);
  }

  const pageSnap = await q.get();
  if (pageSnap.empty) {
    return {
      success: true,
      processedCount: 0,
      projectedCount: 0,
      quarantinedCount: 0,
      skippedCount: 0,
      nextCursor: null,
      hasMore: false,
    };
  }

  let processedCount = 0;
  let projectedCount = 0;
  let quarantinedCount = 0;
  let skippedCount = 0;

  for (const doc of pageSnap.docs) {
    const campId = doc.id;
    processedCount++;

    await db.runTransaction(async (t) => {
      const campRef = db.collection("meal_campaigns").doc(campId);
      const campSnap = await t.get(campRef);
      if (!campSnap.exists) return;

      const qRef = db.collection("quarantined_meal_campaigns").doc(campId);
      const qSnap = await t.get(qRef);

      const pmoRef = db.collection("public_meal_offers").doc(campId);
      const pmoSnap = await t.get(pmoRef);

      // Check whole-collection collision
      if (collidingCampaignIds.has(campId)) {
        if (!qSnap.exists) {
          t.set(qRef, {
            campaignId: campId,
            quarantineReason: "IDENTITY_COLLISION_ACROSS_CAMPAIGNS",
            details: "Campaign has conflicting canonical offerId or document ID colliding with another campaign.",
            quarantinedAt: admin.firestore.FieldValue.serverTimestamp(),
            quarantinedBy: adminUid,
          });
        }
        if (pmoSnap.exists) {
          t.delete(pmoRef);
        }
        quarantinedCount++;
        return;
      }

      // Check existing quarantine record
      if (qSnap.exists) {
        if (pmoSnap.exists) {
          t.delete(pmoRef);
        }
        skippedCount++;
        return;
      }

      const cData = campSnap.data() || {};
      const discount = Number(cData.discountNaira);
      const minSpend = Number(cData.minSpendNaira);
      const budget = Number(cData.campaignBudgetNaira);
      const spent = Number(cData.campaignSpentNaira ?? 0);
      const reserved = Number(cData.campaignReservedNaira ?? 0);
      const status = cData.status;
      const migrationStatus = cData.migrationStatus;

      // Fail-Closed Validation (No Fabricated Defaults!)
      const hasValidDiscount = Number.isFinite(discount) && discount > 0;
      const hasValidMinSpend = Number.isFinite(minSpend) && minSpend >= discount;
      const hasValidBudget = Number.isFinite(budget) && budget > 0 && budget <= 200000;
      const hasValidSpent = Number.isFinite(spent) && spent >= 0;
      const hasValidReserved = Number.isFinite(reserved) && reserved >= 0;
      const hasValidFloor = hasValidBudget && hasValidSpent && hasValidReserved && budget >= spent + reserved;
      const hasValidStatus = ["active", "paused", "ended", "emergency_halt"].includes(status);
      const isMigrationReady = migrationStatus === "ready";

      if (!hasValidDiscount || !hasValidMinSpend || !hasValidBudget || !hasValidFloor || !hasValidStatus || !isMigrationReady) {
        let reason = "INVALID_CAMPAIGN_TERMS";
        if (!hasValidDiscount) reason = "INVALID_DISCOUNT_AMOUNT";
        else if (!hasValidMinSpend) reason = "MIN_SPEND_LESS_THAN_DISCOUNT";
        else if (!hasValidBudget) reason = "BUDGET_EXCEEDS_CAP_OR_INVALID";
        else if (!hasValidFloor) reason = "BUDGET_FLOOR_VIOLATION";
        else if (!hasValidStatus) reason = "INVALID_STATUS";
        else if (!isMigrationReady) reason = "CAMPAIGN_NOT_MIGRATION_READY";

        t.set(qRef, {
          campaignId: campId,
          quarantineReason: reason,
          details: `Campaign failed schema verification: discount=${discount}, minSpend=${minSpend}, budget=${budget}, spent=${spent}, reserved=${reserved}, status=${status}, migration=${migrationStatus}`,
          quarantinedAt: admin.firestore.FieldValue.serverTimestamp(),
          quarantinedBy: adminUid,
        });
        if (pmoSnap.exists) {
          t.delete(pmoRef);
        }
        quarantinedCount++;
        return;
      }

      // Valid & Ready: Compute authoritative availability
      const availableCap = budget - (spent + reserved);
      const isAvailable = status === "active" && availableCap >= discount;

      const publicProjection = {
        id: campId,
        campaignId: campId,
        offerId: cData.offerId || campId,
        vendorId: cData.vendorId || "paywaka-demo-foods",
        vendorName: cData.vendorName || cData.vendorId || "PayWaka Partner Food",
        vendorLogoUrl: cData.vendorLogoUrl || null,
        vendorLogoEmoji: cData.vendorLogoEmoji || "🍗",
        branch: cData.branch || "Main Branch",
        category: cData.category || "Local Delicacies",
        image: cData.image || null,
        isFeatured: Boolean(cData.isFeatured),
        title: cData.title || `${cData.vendorName || "Meal"} Voucher`,
        pointsCost: Number(cData.pointsCost || 0),
        discountNaira: discount,
        minSpendNaira: minSpend,
        isAvailable,
        status,
        createdAt: cData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      t.set(pmoRef, publicProjection);
      projectedCount++;
    });
  }

  const lastDoc = pageSnap.docs[pageSnap.docs.length - 1];
  const hasMore = pageSnap.docs.length === safePageSize;
  const nextCursor = hasMore ? lastDoc.id : null;

  return {
    success: true,
    processedCount,
    projectedCount,
    quarantinedCount,
    skippedCount,
    nextCursor,
    hasMore,
  };
}

export const backfillPublicMealOffers = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const adminUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testAdminUid : null);
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required for backfill operation.");
  }
  const { pageSize, startAfterCampaignId } = request.data || {};
  return await backfillPublicMealOffersCore({ adminUid, pageSize, startAfterCampaignId });
});

/**
 * Server-Managed Bidirectional Cutover Verification Engine.
 *
 * Sessions are stored in verification_runs/{runId} and bound to the admin caller UID.
 * Zero client-passed counters/state: all audit progression, counts, and cutover gating
 * are calculated strictly server-side.
 *
 * Phases:
 * 1. FORWARD_AUDIT: Checks every eligible campaign in meal_campaigns has a matching public_meal_offers projection with accurate isAvailable.
 * 2. REVERSE_AUDIT: Checks every public projection maps to a valid, ready, unquarantined meal_campaigns document, cleaning orphans and stale records.
 * 3. FINAL_RECONCILIATION: Fresh concordance sweep; sets readyForCutover = true ONLY if 100% concordant.
 */
export async function startPublicOffersVerificationRunCore({ adminUid }) {
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required.");
  }
  const adminSnap = await db.collection("users").doc(adminUid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Admin user profile not found.");
  }
  const aData = adminSnap.data() || {};
  if (aData.role !== "admin" && aData.isAdmin !== true) {
    throw new HttpsError("permission-denied", "System administrator role required.");
  }

  const runId = `vrun_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`;
  const runRef = db.collection("verification_runs").doc(runId);

  const initialRecord = {
    runId,
    adminUid,
    phase: "FORWARD_AUDIT",
    cursor: null,
    forwardStats: { campaignsChecked: 0, matchedProjections: 0, discrepancies: 0 },
    reverseStats: { projectionsChecked: 0, validMatched: 0, orphansCleaned: 0, staleCleaned: 0 },
    finalReconciliation: { completed: false, passed: false, checkedCount: 0, errorCount: 0 },
    readyForCutover: false,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  await runRef.set(initialRecord);

  return {
    success: true,
    runId,
    phase: "FORWARD_AUDIT",
    cursor: null,
    readyForCutover: false,
  };
}

export async function stepPublicOffersVerificationRunCore({
  adminUid,
  runId,
  pageSize = 50,
  expectedPhase,
  expectedCursor,
}) {
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required.");
  }
  if (!runId || typeof runId !== "string") {
    throw new HttpsError("invalid-argument", "Valid runId is required.");
  }
  if (!expectedPhase || typeof expectedPhase !== "string") {
    throw new HttpsError("invalid-argument", "expectedPhase must be explicitly supplied.");
  }
  if (expectedCursor === undefined) {
    throw new HttpsError("invalid-argument", "expectedCursor must be explicitly supplied (pass null for initial cursor).");
  }
  if (expectedCursor !== null && typeof expectedCursor !== "string") {
    throw new HttpsError("invalid-argument", "expectedCursor must be null or a string document ID.");
  }

  const adminSnap = await db.collection("users").doc(adminUid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Admin user profile not found.");
  }
  const aData = adminSnap.data() || {};
  if (aData.role !== "admin" && aData.isAdmin !== true) {
    throw new HttpsError("permission-denied", "System administrator role required.");
  }

  const runRef = db.collection("verification_runs").doc(runId);
  const safePageSize = Math.min(Math.max(Number(pageSize) || 50, 1), 100);

  return await db.runTransaction(async (t) => {
    const runSnap = await t.get(runRef);
    if (!runSnap.exists) {
      throw new HttpsError("not-found", `Verification run ${runId} not found.`);
    }
    const runData = runSnap.data();

    // Verify Session Ownership
    if (runData.adminUid !== adminUid) {
      throw new HttpsError("permission-denied", "Verification run is bound to another administrator.");
    }

    // Optimistic Concurrency Checks (Enforce explicit phase & cursor matching)
    if (runData.phase !== expectedPhase) {
      throw new HttpsError("failed-precondition", `Phase mismatch: expected ${expectedPhase}, session is at ${runData.phase}.`);
    }

    const serverCursor = runData.cursor || null;
    const clientCursor = expectedCursor;
    if (clientCursor !== serverCursor) {
      throw new HttpsError("failed-precondition", `Cursor mismatch: expected cursor "${clientCursor}" does not match server cursor "${serverCursor}".`);
    }

    if (runData.phase === "COMPLETED" || runData.phase === "FAILED") {
      return {
        success: true,
        runId,
        phase: runData.phase,
        readyForCutover: runData.readyForCutover,
        forwardStats: runData.forwardStats,
        reverseStats: runData.reverseStats,
        finalReconciliation: runData.finalReconciliation,
        completed: true,
      };
    }

    // -----------------------------------------------------------------------
    // PHASE 1: FORWARD AUDIT (meal_campaigns -> public_meal_offers)
    // -----------------------------------------------------------------------
    if (runData.phase === "FORWARD_AUDIT") {
      let q = db.collection("meal_campaigns").orderBy(admin.firestore.FieldPath.documentId()).limit(safePageSize);
      if (runData.cursor) {
        q = q.startAfter(runData.cursor);
      }
      const pageSnap = await q.get();

      if (pageSnap.empty) {
        // Transition to REVERSE_AUDIT
        t.update(runRef, {
          phase: "REVERSE_AUDIT",
          cursor: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return {
          success: true,
          runId,
          phase: "REVERSE_AUDIT",
          cursor: null,
          readyForCutover: false,
          forwardStats: runData.forwardStats,
          reverseStats: runData.reverseStats,
        };
      }

      let checked = 0;
      let matched = 0;
      let discrepancies = 0;

      for (const doc of pageSnap.docs) {
        checked++;
        const cData = doc.data() || {};
        const campId = doc.id;

        const qRef = db.collection("quarantined_meal_campaigns").doc(campId);
        const qSnap = await t.get(qRef);

        const pmoRef = db.collection("public_meal_offers").doc(campId);
        const pmoSnap = await t.get(pmoRef);

        const isClean = !qSnap.exists;
        const isReady = cData.migrationStatus === "ready";
        const budget = Number(cData.campaignBudgetNaira || 0);
        const spent = Number(cData.campaignSpentNaira || 0);
        const reserved = Number(cData.campaignReservedNaira || 0);
        const discount = Number(cData.discountNaira || 0);
        const minSpend = Number(cData.minSpendNaira || 0);
        const hasValidTerms = discount > 0 && minSpend >= discount && budget > 0 && budget <= 200000;
        const availableCap = budget - (spent + reserved);
        const expectedAvailable = cData.status === "active" && isReady && availableCap >= discount;

        if (isClean && isReady && hasValidTerms) {
          if (!pmoSnap.exists) {
            discrepancies++;
          } else {
            const pData = pmoSnap.data();
            if (pData.isAvailable === expectedAvailable && pData.status === cData.status) {
              matched++;
            } else {
              discrepancies++;
            }
          }
        } else {
          // If quarantined or unmigrated, projection must NOT exist!
          if (pmoSnap.exists) {
            discrepancies++;
          }
        }
      }

      const updatedForwardStats = {
        campaignsChecked: (runData.forwardStats?.campaignsChecked || 0) + checked,
        matchedProjections: (runData.forwardStats?.matchedProjections || 0) + matched,
        discrepancies: (runData.forwardStats?.discrepancies || 0) + discrepancies,
      };

      const lastDoc = pageSnap.docs[pageSnap.docs.length - 1];
      const hasMore = pageSnap.docs.length === safePageSize;
      const nextPhase = hasMore ? "FORWARD_AUDIT" : "REVERSE_AUDIT";
      const nextCursor = hasMore ? lastDoc.id : null;

      t.update(runRef, {
        phase: nextPhase,
        cursor: nextCursor,
        forwardStats: updatedForwardStats,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        runId,
        phase: nextPhase,
        cursor: nextCursor,
        readyForCutover: false,
        forwardStats: updatedForwardStats,
      };
    }

    // -----------------------------------------------------------------------
    // PHASE 2: REVERSE AUDIT (public_meal_offers -> meal_campaigns)
    // -----------------------------------------------------------------------
    if (runData.phase === "REVERSE_AUDIT") {
      let q = db.collection("public_meal_offers").orderBy(admin.firestore.FieldPath.documentId()).limit(safePageSize);
      if (runData.cursor) {
        q = q.startAfter(runData.cursor);
      }
      const pageSnap = await q.get();

      if (pageSnap.empty) {
        // Transition to FINAL_RECONCILIATION
        t.update(runRef, {
          phase: "FINAL_RECONCILIATION",
          cursor: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return {
          success: true,
          runId,
          phase: "FINAL_RECONCILIATION",
          cursor: null,
          readyForCutover: false,
          forwardStats: runData.forwardStats,
          reverseStats: runData.reverseStats,
        };
      }

      let checked = 0;
      let validMatched = 0;
      let orphansCleaned = 0;
      let staleCleaned = 0;

      // First pass: execute ALL reads before any writes
      const auditItems = [];
      for (const doc of pageSnap.docs) {
        const pmoId = doc.id;
        const campRef = db.collection("meal_campaigns").doc(pmoId);
        const campSnap = await t.get(campRef);
        const qRef = db.collection("quarantined_meal_campaigns").doc(pmoId);
        const qSnap = await t.get(qRef);
        auditItems.push({ doc, campSnap, qSnap });
      }

      // Second pass: execute all writes
      for (const item of auditItems) {
        checked++;
        const { doc, campSnap, qSnap } = item;

        if (!campSnap.exists) {
          // Orphan projection without authoritative campaign -> Clean up!
          t.delete(doc.ref);
          orphansCleaned++;
        } else if (qSnap.exists) {
          // Stale projection of quarantined campaign -> Clean up!
          t.delete(doc.ref);
          staleCleaned++;
        } else {
          const cData = campSnap.data() || {};
          if (cData.migrationStatus !== "ready") {
            t.delete(doc.ref);
            staleCleaned++;
          } else {
            validMatched++;
          }
        }
      }

      const updatedReverseStats = {
        projectionsChecked: (runData.reverseStats?.projectionsChecked || 0) + checked,
        validMatched: (runData.reverseStats?.validMatched || 0) + validMatched,
        orphansCleaned: (runData.reverseStats?.orphansCleaned || 0) + orphansCleaned,
        staleCleaned: (runData.reverseStats?.staleCleaned || 0) + staleCleaned,
      };

      const lastDoc = pageSnap.docs[pageSnap.docs.length - 1];
      const hasMore = pageSnap.docs.length === safePageSize;
      const nextPhase = hasMore ? "REVERSE_AUDIT" : "FINAL_RECONCILIATION";
      const nextCursor = hasMore ? lastDoc.id : null;

      t.update(runRef, {
        phase: nextPhase,
        cursor: nextCursor,
        reverseStats: updatedReverseStats,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        runId,
        phase: nextPhase,
        cursor: nextCursor,
        readyForCutover: false,
        reverseStats: updatedReverseStats,
      };
    }

    // -----------------------------------------------------------------------
    // PHASE 3: FINAL RECONCILIATION & CUTOVER GATE (Bounded & Resumable)
    // -----------------------------------------------------------------------
    if (runData.phase === "FINAL_RECONCILIATION") {
      let q = db.collection("public_meal_offers").orderBy(admin.firestore.FieldPath.documentId()).limit(safePageSize);
      if (runData.cursor) {
        q = q.startAfter(runData.cursor);
      }
      const pageSnap = await q.get();

      if (pageSnap.empty) {
        const forwardDiscrepancies = Number(runData.forwardStats?.discrepancies || 0);
        const totalErrors = Number(runData.finalReconciliation?.errorCount || 0);
        const passed = forwardDiscrepancies === 0 && totalErrors === 0;
        const finalPhase = passed ? "COMPLETED" : "FAILED";

        t.update(runRef, {
          phase: finalPhase,
          readyForCutover: passed,
          cursor: null,
          "finalReconciliation.completed": true,
          "finalReconciliation.passed": passed,
          "finalReconciliation.forwardDiscrepancies": forwardDiscrepancies,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        return {
          success: true,
          runId,
          phase: finalPhase,
          readyForCutover: passed,
          forwardStats: runData.forwardStats,
          reverseStats: runData.reverseStats,
          finalReconciliation: {
            ...(runData.finalReconciliation || {}),
            completed: true,
            passed,
            forwardDiscrepancies,
          },
        };
      }

      // First pass: perform all reads before writes
      const reconItems = [];
      for (const pDoc of pageSnap.docs) {
        const cRef = db.collection("meal_campaigns").doc(pDoc.id);
        const cSnap = await t.get(cRef);
        const qRef = db.collection("quarantined_meal_campaigns").doc(pDoc.id);
        const qSnap = await t.get(qRef);
        reconItems.push({ pDoc, cSnap, qSnap });
      }

      let stepErrors = 0;
      for (const item of reconItems) {
        const { pDoc, cSnap, qSnap } = item;
        if (!cSnap.exists || qSnap.exists) {
          stepErrors++;
          continue;
        }

        const cData = cSnap.data() || {};
        const pData = pDoc.data() || {};
        const budget = Number(cData.campaignBudgetNaira || 0);
        const spent = Number(cData.campaignSpentNaira || 0);
        const reserved = Number(cData.campaignReservedNaira || 0);
        const discount = Number(cData.discountNaira || 0);
        const availableCap = budget - (spent + reserved);
        const expectedAvailable = cData.status === "active" && cData.migrationStatus === "ready" && availableCap >= discount;

        if (pData.isAvailable !== expectedAvailable || pData.status !== cData.status) {
          stepErrors++;
        }
      }

      const totalChecked = (runData.finalReconciliation?.checkedCount || 0) + pageSnap.docs.length;
      const totalErrors = (runData.finalReconciliation?.errorCount || 0) + stepErrors;

      const lastDoc = pageSnap.docs[pageSnap.docs.length - 1];
      const hasMore = pageSnap.docs.length === safePageSize;
      const nextCursor = hasMore ? lastDoc.id : null;

      if (hasMore) {
        t.update(runRef, {
          cursor: nextCursor,
          "finalReconciliation.checkedCount": totalChecked,
          "finalReconciliation.errorCount": totalErrors,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        return {
          success: true,
          runId,
          phase: "FINAL_RECONCILIATION",
          cursor: nextCursor,
          readyForCutover: false,
          forwardStats: runData.forwardStats,
          reverseStats: runData.reverseStats,
          finalReconciliation: {
            checkedCount: totalChecked,
            errorCount: totalErrors,
          },
        };
      } else {
        const forwardDiscrepancies = Number(runData.forwardStats?.discrepancies || 0);
        const passed = forwardDiscrepancies === 0 && totalErrors === 0;
        const finalPhase = passed ? "COMPLETED" : "FAILED";

        t.update(runRef, {
          phase: finalPhase,
          readyForCutover: passed,
          cursor: null,
          "finalReconciliation.completed": true,
          "finalReconciliation.passed": passed,
          "finalReconciliation.checkedCount": totalChecked,
          "finalReconciliation.errorCount": totalErrors,
          "finalReconciliation.forwardDiscrepancies": forwardDiscrepancies,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        return {
          success: true,
          runId,
          phase: finalPhase,
          readyForCutover: passed,
          forwardStats: runData.forwardStats,
          reverseStats: runData.reverseStats,
          finalReconciliation: {
            completed: true,
            passed,
            checkedCount: totalChecked,
            errorCount: totalErrors,
            forwardDiscrepancies,
          },
        };
      }
    }
  });
}

export async function finalizePublicOffersVerificationRunCore({ adminUid, runId }) {
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required.");
  }
  const runRef = db.collection("verification_runs").doc(runId);
  const runSnap = await runRef.get();
  if (!runSnap.exists) {
    throw new HttpsError("not-found", `Verification run ${runId} not found.`);
  }
  const runData = runSnap.data();
  if (runData.adminUid !== adminUid) {
    throw new HttpsError("permission-denied", "Unauthorized session access.");
  }

  return {
    success: true,
    runId,
    readyForCutover: runData.readyForCutover === true,
    phase: runData.phase,
    forwardStats: runData.forwardStats,
    reverseStats: runData.reverseStats,
    finalReconciliation: runData.finalReconciliation,
  };
}

export const startPublicOffersVerificationRun = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const adminUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testAdminUid : null);
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required.");
  }
  return await startPublicOffersVerificationRunCore({ adminUid });
});

export const stepPublicOffersVerificationRun = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const adminUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testAdminUid : null);
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required.");
  }
  const { runId, pageSize, expectedPhase, expectedCursor } = request.data || {};
  return await stepPublicOffersVerificationRunCore({ adminUid, runId, pageSize, expectedPhase, expectedCursor });
});

export const finalizePublicOffersVerificationRun = onCall({ cors: true, timeoutSeconds: 300 }, async (request) => {
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const adminUid = request.auth?.uid || (isEmulator && !request.auth ? request.data?.testAdminUid : null);
  if (!adminUid) {
    throw new HttpsError("unauthenticated", "Admin authentication required.");
  }
  const { runId } = request.data || {};
  return await finalizePublicOffersVerificationRunCore({ adminUid, runId });
});


// =========================================================================
// SERVER-SIDE RFC 6238 TOTP 2FA (Works in both Emulator & Production)
// =========================================================================

const TOTP_MAX_ATTEMPTS = 5;
const TOTP_LOCKOUT_MS = 15 * 60 * 1000;
const TOTP_REAUTH_WINDOW_SECONDS = 5 * 60;

async function isEmailVerifiedForRequest(request, uid) {
  if (request.auth?.token?.email_verified === true) return true;
  try {
    const authUser = await admin.auth().getUser(uid);
    return Boolean(authUser?.emailVerified);
  } catch {
    return false;
  }
}

export const initTotpSetup = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Sign in required to configure 2FA.");
    }

    const emailVerified = await isEmailVerifiedForRequest(request, uid);
    if (!emailVerified) {
      throw new HttpsError(
        "failed-precondition",
        "Please verify your email address before enabling 2FA.",
      );
    }

    const authTime = Number(request.auth?.token?.auth_time || 0);
    const nowSec = Math.floor(Date.now() / 1000);
    if (authTime > 0 && nowSec - authTime > TOTP_REAUTH_WINDOW_SECONDS) {
      throw new HttpsError(
        "failed-precondition",
        "REAUTH_REQUIRED: For your security, please confirm your password before configuring 2FA.",
      );
    }

    const totpDocRef = db
      .collection("users")
      .doc(uid)
      .collection("private_security")
      .doc("totp");
    const existingSnap = await totpDocRef.get();
    if (existingSnap.exists && existingSnap.data()?.status === "enabled") {
      throw new HttpsError(
        "failed-precondition",
        "Two-factor authentication is already enabled on this account.",
      );
    }

    const secretBase32 = generateTotpSecret(20);
    const encryptedSecret = encryptSecret(secretBase32, getTotpEncryptionKey());
    const userDocSnap = await db.collection("users").doc(uid).get();
    const userData = userDocSnap.exists ? userDocSnap.data() || {} : {};
    const accountLabel =
      request.auth?.token?.email ||
      userData.userEmail ||
      userData.userName ||
      uid;

    await totpDocRef.set({
      status: "pending",
      encryptedSecret,
      attempts: 0,
      lockedUntil: null,
      lastUsedStep: null,
      recoveryCodes: [],
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const otpauthUri = buildOtpAuthUri({
      secret: secretBase32,
      accountLabel,
      issuer: "PayWaka",
    });

    return {
      status: "pending",
      otpauthUri,
      manualKey: secretBase32,
      issuer: "PayWaka",
    };
  },
);

export const confirmTotpEnrollment = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Sign in required to confirm 2FA.");
    }

    const code = String(request.data?.code || "").replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) {
      throw new HttpsError("invalid-argument", "Please enter a valid 6-digit code.");
    }

    const totpDocRef = db
      .collection("users")
      .doc(uid)
      .collection("private_security")
      .doc("totp");
    const totpSnap = await totpDocRef.get();
    if (!totpSnap.exists || !totpSnap.data()?.encryptedSecret) {
      throw new HttpsError(
        "failed-precondition",
        "No active 2FA setup session found. Please restart setup.",
      );
    }

    const totpData = totpSnap.data() || {};
    const nowMs = Date.now();
    if (totpData.lockedUntil && Number(totpData.lockedUntil) > nowMs) {
      const waitMins = Math.max(1, Math.ceil((Number(totpData.lockedUntil) - nowMs) / 60000));
      throw new HttpsError(
        "resource-exhausted",
        `Too many failed verification attempts. Try again in ${waitMins} minute(s).`,
      );
    }

    const secretBase32 = decryptSecret(totpData.encryptedSecret, getTotpEncryptionKey());
    const check = verifyTotpCode({
      secretBase32,
      token: code,
      window: 1,
      lastUsedStep: totpData.lastUsedStep ?? null,
    });

    if (!check.valid) {
      const nextAttempts = Number(totpData.attempts || 0) + 1;
      const shouldLock = nextAttempts >= TOTP_MAX_ATTEMPTS;
      await totpDocRef.update({
        attempts: nextAttempts,
        lockedUntil: shouldLock ? nowMs + TOTP_LOCKOUT_MS : null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      throw new HttpsError(
        "invalid-argument",
        check.replayed
          ? "This code was already used. Wait for the next 30-second code."
          : "Incorrect or expired 6-digit code. Check your authenticator app and try again.",
      );
    }

    const { plainCodes, hashedCodes } = generateRecoveryCodes(8, getTotpEncryptionKey());
    const authTime = Number(request.auth?.token?.auth_time || Math.floor(nowMs / 1000));

    await Promise.all([
      totpDocRef.update({
        status: "enabled",
        attempts: 0,
        lockedUntil: null,
        lastUsedStep: check.matchedStep,
        recoveryCodes: hashedCodes,
        lastVerifiedAuthTime: authTime,
        enabledAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }),
      db.collection("users").doc(uid).set(
        {
          twoFactorEnabled: true,
          twoFactor: true,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
      db.collection("users").doc(uid).collection("preferences").doc(uid).set(
        { twoFactor: true },
        { merge: true },
      ),
    ]);

    await notifyUserSafe({
      uid,
      title: "Two-Factor Authentication Enabled",
      message: "Authenticator 2FA is now protecting your PayWaka account.",
      type: "alert",
      category: "security",
      details: "Authenticator app verified",
      link: "/settings",
    });

    return {
      status: "enrolled",
      recoveryCodes: plainCodes,
      verifiedAuthTime: authTime,
    };
  },
);

export const verifyTotpLoginCode = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Authentication required.");
    }

    const rawCode = String(request.data?.code || "").trim();
    if (!rawCode) {
      throw new HttpsError("invalid-argument", "Please enter your 6-digit authenticator code or a recovery code.");
    }

    const totpDocRef = db
      .collection("users")
      .doc(uid)
      .collection("private_security")
      .doc("totp");
    const totpSnap = await totpDocRef.get();
    if (!totpSnap.exists || totpSnap.data()?.status !== "enabled") {
      throw new HttpsError("failed-precondition", "2FA is not active on this account.");
    }

    const totpData = totpSnap.data() || {};
    const nowMs = Date.now();
    if (totpData.lockedUntil && Number(totpData.lockedUntil) > nowMs) {
      const waitMins = Math.max(1, Math.ceil((Number(totpData.lockedUntil) - nowMs) / 60000));
      throw new HttpsError(
        "resource-exhausted",
        `Too many failed attempts. Please wait ${waitMins} minute(s) before trying again.`,
      );
    }

    const secretBase32 = decryptSecret(totpData.encryptedSecret, getTotpEncryptionKey());
    const digitsOnly = rawCode.replace(/\D/g, "");
    let valid = false;
    let usedRecoveryCode = false;
    let nextStep = totpData.lastUsedStep ?? null;
    let nextRecoveryCodes = totpData.recoveryCodes || [];

    if (/^\d{6}$/.test(rawCode) || (digitsOnly.length === 6 && !/[a-zA-Z]/.test(rawCode))) {
      const check = verifyTotpCode({
        secretBase32,
        token: digitsOnly,
        window: 1,
        lastUsedStep: totpData.lastUsedStep ?? null,
      });
      if (check.valid) {
        valid = true;
        nextStep = check.matchedStep;
      } else if (check.replayed) {
        throw new HttpsError(
          "invalid-argument",
          "This authenticator code was already used. Wait for the next code.",
        );
      }
    } else {
      const recCheck = consumeRecoveryCode(
        rawCode,
        totpData.recoveryCodes || [],
        getTotpEncryptionKey(),
      );
      if (recCheck.valid) {
        valid = true;
        usedRecoveryCode = true;
        nextRecoveryCodes = recCheck.updatedCodes;
      }
    }

    if (!valid) {
      const nextAttempts = Number(totpData.attempts || 0) + 1;
      const shouldLock = nextAttempts >= TOTP_MAX_ATTEMPTS;
      await totpDocRef.update({
        attempts: nextAttempts,
        lockedUntil: shouldLock ? nowMs + TOTP_LOCKOUT_MS : null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      throw new HttpsError(
        "invalid-argument",
        "Incorrect verification code. Check your authenticator app and try again.",
      );
    }

    const authTime = Number(request.auth?.token?.auth_time || Math.floor(nowMs / 1000));
    await totpDocRef.update({
      attempts: 0,
      lockedUntil: null,
      lastUsedStep: nextStep,
      recoveryCodes: nextRecoveryCodes,
      lastVerifiedAuthTime: authTime,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const remainingRecoveryCodes = Array.isArray(nextRecoveryCodes)
      ? nextRecoveryCodes.filter((c) => !c?.used).length
      : 0;

    return {
      verified: true,
      usedRecoveryCode,
      remainingRecoveryCodes,
      verifiedAuthTime: authTime,
    };
  },
);

export const disableTotp = onCall(
  { cors: true, secrets: ALL_PIN_SECRETS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Sign in required to manage 2FA.");
    }

    const totpDocRef = db
      .collection("users")
      .doc(uid)
      .collection("private_security")
      .doc("totp");
    const totpSnap = await totpDocRef.get();

    const code = String(request.data?.code || "").trim();
    const authTime = Number(request.auth?.token?.auth_time || 0);
    const nowSec = Math.floor(Date.now() / 1000);
    const recentlyReauthenticated = authTime > 0 && nowSec - authTime <= TOTP_REAUTH_WINDOW_SECONDS;

    let authorized = recentlyReauthenticated;
    if (!authorized && code && totpSnap.exists && totpSnap.data()?.encryptedSecret) {
      const totpData = totpSnap.data() || {};
      const secretBase32 = decryptSecret(totpData.encryptedSecret, getTotpEncryptionKey());
      const digitsOnly = code.replace(/\D/g, "");
      if (digitsOnly.length === 6 && !/[a-zA-Z]/.test(code)) {
        authorized = verifyTotpCode({ secretBase32, token: digitsOnly, window: 1 }).valid;
      } else {
        authorized = consumeRecoveryCode(
          code,
          totpData.recoveryCodes || [],
          getTotpEncryptionKey(),
        ).valid;
      }
      if (!authorized) {
        throw new HttpsError("invalid-argument", "Incorrect authenticator code.");
      }
    }

    if (!authorized) {
      throw new HttpsError(
        "failed-precondition",
        "REAUTH_REQUIRED: Please enter your current 6-digit authenticator code or confirm your password to disable 2FA.",
      );
    }

    await Promise.all([
      totpDocRef.delete().catch(() => { }),
      db.collection("users").doc(uid).set(
        {
          twoFactorEnabled: false,
          twoFactor: false,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
      db.collection("users").doc(uid).collection("preferences").doc(uid).set(
        { twoFactor: false },
        { merge: true },
      ),
    ]);

    await notifyUserSafe({
      uid,
      title: "Two-Factor Authentication Disabled",
      message: "Authenticator 2FA was turned off on your PayWaka account. Re-enable it anytime in Settings.",
      type: "alert",
      category: "security",
      details: "Authenticator removed",
      link: "/settings",
    });

    return { status: "disabled" };
  },
);

// =========================================================================
// ADMIN PUSH & IN-APP NOTIFICATION CAMPAIGNS
// =========================================================================

async function assertAdminCaller(request, requiredPermission = "notifications:send") {
  return await verifyAdmin(request, requiredPermission);
}

export const adminSendNotification = onCall({ cors: true }, async (request) => {
  const adminUid = await assertAdminCaller(request);
  const {
    targetMode = "all",
    targetIdentifier = "",
    title = "",
    message = "",
    type = "info",
    details = "",
    link = "/Notifications",
    sendPush = true,
    testToSelf = false,
  } = request.data || {};

  const cleanTitle = String(title || "").trim();
  const cleanMessage = String(message || "").trim();
  const cleanDetails = String(details || "").trim();
  const cleanType = ["info", "success", "alert", "promo"].includes(String(type))
    ? String(type)
    : "info";
  const cleanLink = String(link || "/Notifications").trim();
  const isSelfTest = Boolean(testToSelf);
  const resolvedMode = isSelfTest ? "single" : targetMode;

  if (!cleanTitle || cleanTitle.length > 80) {
    throw new HttpsError("invalid-argument", "Notification title is required (1–80 characters).");
  }
  if (!cleanMessage || cleanMessage.length > 500) {
    throw new HttpsError("invalid-argument", "Notification message is required (1–500 characters).");
  }
  if (cleanDetails.length > 300) {
    throw new HttpsError("invalid-argument", "Optional details must be 300 characters or fewer.");
  }
  if (cleanLink && !cleanLink.startsWith("/")) {
    throw new HttpsError("invalid-argument", "Deep-link path must start with '/'.");
  }
  if (!isSelfTest && !["single", "all", "marketing_opted_in"].includes(targetMode)) {
    throw new HttpsError("invalid-argument", "Invalid targetMode.");
  }

  let targetUids = [];
  if (isSelfTest) {
    targetUids = [adminUid];
  } else if (targetMode === "single") {
    const ident = String(targetIdentifier || "").trim();
    if (!ident) {
      throw new HttpsError("invalid-argument", "Please provide a recipient email or UID.");
    }
    if (ident.includes("@")) {
      const lowerIdent = ident.toLowerCase();
      const canonAttempt = validateAndCanonicalizeEmail(lowerIdent, {
        allowPlusInCanonicalLookup: true,
      });
      let userSnap = await db.collection("users").where("userEmail", "==", ident).limit(1).get();
      if (userSnap.empty && lowerIdent !== ident) {
        userSnap = await db.collection("users").where("userEmail", "==", lowerIdent).limit(1).get();
      }
      if (userSnap.empty && canonAttempt.valid) {
        userSnap = await db
          .collection("users")
          .where("canonicalEmail", "==", canonAttempt.canonicalEmail)
          .limit(1)
          .get();
      }
      if (userSnap.empty) {
        userSnap = await db.collection("users").where("email", "==", lowerIdent).limit(1).get();
      }
      if (userSnap.empty) {
        throw new HttpsError("not-found", `No user found matching email "${ident}".`);
      }
      targetUids = [userSnap.docs[0].id];
    } else {
      const uidSnap = await db.collection("users").doc(ident).get();
      if (!uidSnap.exists) {
        throw new HttpsError("not-found", `No user found with UID "${ident}".`);
      }
      targetUids = [uidSnap.id];
    }
  } else if (targetMode === "marketing_opted_in") {
    const snap = await db.collection("users").get();
    targetUids = snap.docs
      .filter((d) => {
        const data = d.data() || {};
        const optedIn = data.marketingOptIn === true || data.marketingEmails === true;
        return optedIn && data.notificationsEnabled !== false;
      })
      .map((d) => d.id);
  } else {
    const snap = await db.collection("users").get();
    targetUids = snap.docs.map((d) => d.id);
  }

  if (targetUids.length === 0) {
    throw new HttpsError("failed-precondition", "No matching recipients found for this audience.");
  }

  const campaignRef = db.collection("admin_notification_campaigns").doc();
  const dispatchStats = await dispatchBulkNotifications({
    db,
    admin,
    getMessaging,
    logger,
    targetUids,
    sendPush: Boolean(sendPush),
    payload: {
      title: cleanTitle,
      message: cleanMessage,
      details: cleanDetails,
      type: cleanType,
      category: cleanType === "promo" ? "promo" : "announcement",
      link: cleanLink || "/Notifications",
      source: "admin",
      metadata: {
        campaignId: campaignRef.id,
        sentBy: adminUid,
        targetMode: isSelfTest ? "self_test" : resolvedMode,
      },
    },
  });

  await Promise.all([
    campaignRef.set({
      title: cleanTitle,
      message: cleanMessage,
      details: cleanDetails,
      type: cleanType,
      link: cleanLink || "/Notifications",
      targetMode: isSelfTest ? "self_test" : resolvedMode,
      targetIdentifier: isSelfTest
        ? adminUid
        : targetMode === "single"
          ? String(targetIdentifier).trim()
          : null,
      sendPush: Boolean(sendPush),
      recipientCount: dispatchStats.recipientCount,
      pushSuccessCount: dispatchStats.pushSuccessCount,
      pushFailureCount: dispatchStats.pushFailureCount,
      sentBy: adminUid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    }),
    db.collection("admin_audit_logs").add({
      action: isSelfTest ? "ADMIN_TEST_PUSH" : "ADMIN_SEND_NOTIFICATION",
      adminUid,
      campaignId: campaignRef.id,
      targetMode: isSelfTest ? "self_test" : resolvedMode,
      recipientCount: dispatchStats.recipientCount,
      title: cleanTitle,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    }),
  ]);

  return {
    status: "success",
    campaignId: campaignRef.id,
    ...dispatchStats,
  };
});

export const adminGetNotificationHistory = onCall({ cors: true }, async (request) => {
  await assertAdminCaller(request);
  const snap = await db
    .collection("admin_notification_campaigns")
    .orderBy("createdAt", "desc")
    .limit(25)
    .get();

  const campaigns = snap.docs.map((d) => {
    const data = d.data() || {};
    return {
      id: d.id,
      ...data,
      createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
    };
  });

  return { status: "success", campaigns };
});

// =========================================================================
// ACCOUNT RECOVERY & ON-BRAND PASSWORD RESET
// =========================================================================

const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
const PASSWORD_RESET_WINDOW_MS = 60 * 60 * 1000;
const PASSWORD_RESET_MAX_PER_HOUR = 5;

function getResendClient() {
  let apiKey = process.env.RESEND_API_KEY || "";
  if (!apiKey) {
    try {
      apiKey = RESEND_API_KEY.value() || "";
    } catch {
      apiKey = "";
    }
  }
  return apiKey ? new Resend(apiKey) : null;
}

function getResendFromAddress() {
  return process.env.RESEND_FROM_EMAIL || "PayWaka Security <onboarding@resend.dev>";
}

function resolveSafeAppOrigin(requestedOrigin) {
  const fallbackOrigin = "https://paywaka.com";
  if (!requestedOrigin || typeof requestedOrigin !== "string") {
    return fallbackOrigin;
  }
  try {
    const parsed = new URL(requestedOrigin);
    const hostname = parsed.hostname.toLowerCase();
    const isProdOrigin =
      parsed.protocol === "https:" &&
      (hostname === "paywaka.com" ||
        hostname === "www.paywaka.com" ||
        hostname === "vtu-site-43118.web.app" ||
        hostname === "vtu-site-43118.firebaseapp.com" ||
        hostname.endsWith(".netlify.app"));
    const isDevOrigin =
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname.startsWith("192.168.") ||
        hostname.startsWith("10."));
    if (isProdOrigin || isDevOrigin) {
      return parsed.origin;
    }
  } catch {
    // Fallback to production origin
  }
  return fallbackOrigin;
}

export const requestPasswordResetEmail = onCall(
  { cors: true, secrets: [RESEND_API_KEY] },
  async (request) => {
    const rawEmail = String(request.data?.email || "").trim().toLowerCase();
    const portal =
      String(request.data?.portal || "customer").toLowerCase() === "merchant"
        ? "merchant"
        : "customer";

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      throw new HttpsError(
        "invalid-argument",
        "Please enter a valid email address.",
      );
    }

    const nowMs = Date.now();
    const emailHash = crypto.createHash("sha256").update(rawEmail).digest("hex");
    const rateRef = db.collection("password_reset_rate_limits").doc(emailHash);
    const rateSnap = await rateRef.get();
    const rateData = rateSnap.exists ? rateSnap.data() || {} : {};

    const lastRequestedAt = Number(rateData.lastRequestedAt || 0);
    if (lastRequestedAt && nowMs - lastRequestedAt < PASSWORD_RESET_COOLDOWN_MS) {
      const waitSec = Math.max(
        1,
        Math.ceil((PASSWORD_RESET_COOLDOWN_MS - (nowMs - lastRequestedAt)) / 1000),
      );
      throw new HttpsError(
        "resource-exhausted",
        `Please wait ${waitSec}s before requesting another recovery email.`,
      );
    }

    const recentTimestamps = (
      Array.isArray(rateData.recentTimestamps) ? rateData.recentTimestamps : []
    ).filter((ts) => Number.isFinite(Number(ts)) && nowMs - Number(ts) < PASSWORD_RESET_WINDOW_MS);

    if (recentTimestamps.length >= PASSWORD_RESET_MAX_PER_HOUR) {
      throw new HttpsError(
        "resource-exhausted",
        "Too many recovery attempts for this email. Please try again in an hour.",
      );
    }

    recentTimestamps.push(nowMs);
    await rateRef.set(
      {
        lastRequestedAt: nowMs,
        recentTimestamps,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    let userRecord = null;
    try {
      userRecord = await admin.auth().getUserByEmail(rawEmail);
    } catch (lookupErr) {
      if (lookupErr?.code === "auth/user-not-found") {
        // Anti-enumeration: uniform delay and identical success shape
        await new Promise((resolve) => setTimeout(resolve, 120));
        logger.info(`[PasswordReset] Recovery requested for unregistered email hash ${emailHash.slice(0, 12)}`);
        return { status: "sent", cooldownSeconds: 60 };
      }
      throw lookupErr;
    }

    if (userRecord.disabled) {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { status: "sent", cooldownSeconds: 60 };
    }

    const providerIds = (userRecord.providerData || []).map((p) => p.providerId);
    const isGoogleOnly =
      providerIds.includes("google.com") && !providerIds.includes("password");

    const userSnap = await db.collection("users").doc(userRecord.uid).get().catch(() => null);
    const userData = userSnap?.exists ? userSnap.data() || {} : {};
    const displayName =
      userData.firstName ||
      userData.userName ||
      userRecord.displayName ||
      rawEmail.split("@")[0] ||
      "there";

    const appOrigin = resolveSafeAppOrigin(
      request.data?.origin || request.rawRequest?.headers?.origin,
    );
    const firebaseResetLink = await admin.auth().generatePasswordResetLink(rawEmail);
    const parsedFirebaseLink = new URL(firebaseResetLink);
    const oobCode = parsedFirebaseLink.searchParams.get("oobCode");
    if (!oobCode) {
      throw new HttpsError("internal", "Unable to generate a secure reset token.");
    }

    const inAppResetUrl = `${appOrigin}/auth/reset-password?mode=resetPassword&oobCode=${encodeURIComponent(
      oobCode,
    )}&portal=${encodeURIComponent(portal)}`;

    await rateRef.set(
      {
        uid: userRecord.uid,
        lastResetRequestedAt: nowMs,
        portal,
        appOrigin,
      },
      { merge: true },
    );

    const requestTime = new Date().toLocaleString("en-GB", {
      timeZone: "Africa/Lagos",
      dateStyle: "medium",
      timeStyle: "short",
    });

    const resend = getResendClient();
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";

    if (resend) {
      try {
        const { error } = await resend.emails.send({
          from: getResendFromAddress(),
          to: rawEmail,
          subject: "Reset your PayWaka password",
          html: getPasswordResetEmailHtml({
            displayName,
            email: rawEmail,
            resetUrl: inAppResetUrl,
            requestTime,
            isGoogleOnly,
            portal,
          }),
          attachments: [getPaywakaLogoAttachment()],
        });
        if (error) {
          logger.error("[PasswordReset] Resend returned error:", error);
          if (!isEmulator) {
            throw new HttpsError(
              "unavailable",
              "Unable to send recovery email right now. Please try again shortly.",
            );
          }
        }
      } catch (mailErr) {
        logger.error("[PasswordReset] Email dispatch failed:", mailErr);
        if (!isEmulator) {
          throw new HttpsError(
            "unavailable",
            "Unable to send recovery email right now. Please try again shortly.",
          );
        }
      }
    } else if (!isEmulator) {
      throw new HttpsError(
        "failed-precondition",
        "Email delivery service is not configured.",
      );
    }

    if (isEmulator) {
      logger.info(`[PasswordReset Emulator Link] ${rawEmail} -> ${inAppResetUrl}`);
    }

    return { status: "sent", cooldownSeconds: 60 };
  },
);

export const notifyPasswordResetCompleted = onCall(
  { cors: true, secrets: [RESEND_API_KEY] },
  async (request) => {
    const rawEmail = String(request.data?.email || "").trim().toLowerCase();
    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return { status: "ignored" };
    }

    const emailHash = crypto.createHash("sha256").update(rawEmail).digest("hex");
    const rateRef = db.collection("password_reset_rate_limits").doc(emailHash);
    const rateSnap = await rateRef.get();
    if (!rateSnap.exists) {
      return { status: "ignored" };
    }

    const rateData = rateSnap.data() || {};
    const uid = rateData.uid;
    const lastResetRequestedAt = Number(rateData.lastResetRequestedAt || 0);
    const alreadyNotifiedAt = Number(rateData.completionNotifiedForRequestAt || 0);

    if (
      !uid ||
      !lastResetRequestedAt ||
      Date.now() - lastResetRequestedAt > 90 * 60 * 1000 ||
      alreadyNotifiedAt === lastResetRequestedAt
    ) {
      return { status: "ignored" };
    }

    await rateRef.set(
      {
        completionNotifiedForRequestAt: lastResetRequestedAt,
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    const userSnap = await db.collection("users").doc(uid).get().catch(() => null);
    const userData = userSnap?.exists ? userSnap.data() || {} : {};
    const displayName = userData.firstName || userData.userName || "there";
    const appOrigin = resolveSafeAppOrigin(rateData.appOrigin);
    const loginPath = rateData.portal === "merchant" ? "/merchant/login" : "/auth/login";
    const loginUrl = `${appOrigin}${loginPath}`;

    await Promise.allSettled([
      notifyUserSafe({
        uid,
        title: "Account Password Reset",
        message:
          "Your PayWaka account password was recently changed. If this wasn't you, secure your account immediately.",
        type: "alert",
        category: "security",
        details: "Password reset completed via recovery link",
        link: "/settings",
        sendPush: true,
      }),
      db.collection("admin_audit_logs").doc().set({
        uid,
        action: "PASSWORD_RESET_COMPLETED",
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
      }),
    ]);

    const resend = getResendClient();
    if (resend) {
      const eventTime = new Date().toLocaleString("en-GB", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
      });
      await resend.emails
        .send({
          from: getResendFromAddress(),
          to: rawEmail,
          subject: "Your PayWaka password was changed",
          html: getPasswordChangedEmailHtml({
            displayName,
            email: rawEmail,
            eventTime,
            loginUrl,
          }),
          attachments: [getPaywakaLogoAttachment()],
        })
        .catch((err) => {
          logger.warn("[PasswordReset] Confirmation email warning:", err?.message || err);
        });
    }

    return { status: "notified" };
  },
);

// =========================================================================
// ANTI-DUPLICATE EMAIL AVAILABILITY & ON-BRAND EMAIL VERIFICATION
// =========================================================================

const EMAIL_VERIFY_COOLDOWN_MS = 45 * 1000;
const EMAIL_VERIFY_WINDOW_MS = 60 * 60 * 1000;
const EMAIL_VERIFY_MAX_PER_HOUR = 8;

export const checkCanonicalEmailAvailability = onCall({ cors: true }, async (request) => {
  const rawEmail = String(request.data?.email || "").trim();
  const emailCheck = validateAndCanonicalizeEmail(rawEmail);

  if (!emailCheck.valid) {
    throw new HttpsError("invalid-argument", emailCheck.message, {
      code: emailCheck.code,
    });
  }

  const callerUid = request.auth?.uid || null;
  const canonicalHash = computeCanonicalEmailHash(emailCheck.canonicalEmail);

  // 1. Atomic canonical lock lookup
  const lockSnap = await db.collection("unique_emails").doc(canonicalHash).get();
  if (lockSnap.exists && lockSnap.data()?.uid && lockSnap.data().uid !== callerUid) {
    throw new HttpsError(
      "already-exists",
      "An account associated with this email address already exists. Please sign in to your existing account.",
      { code: "DUPLICATE_CANONICAL_EMAIL" },
    );
  }

  // 2. Fallback scan against legacy user docs before unique_emails backfill
  const [canonUsers, emailUsers, userEmailUsers] = await Promise.all([
    db.collection("users").where("canonicalEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
    db.collection("users").where("email", "==", emailCheck.canonicalEmail).limit(2).get(),
    db.collection("users").where("userEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
  ]);

  const conflictDoc = [...canonUsers.docs, ...emailUsers.docs, ...userEmailUsers.docs].find(
    (d) => d.id !== callerUid,
  );
  if (conflictDoc) {
    throw new HttpsError(
      "already-exists",
      "An account associated with this email address already exists. Please sign in to your existing account.",
      { code: "DUPLICATE_CANONICAL_EMAIL" },
    );
  }

  // 3. Check Firebase Auth for the canonical primary address as well
  try {
    const existingAuthUser = await admin.auth().getUserByEmail(emailCheck.canonicalEmail);
    if (existingAuthUser && existingAuthUser.uid !== callerUid) {
      throw new HttpsError(
        "already-exists",
        "An account associated with this email address already exists. Please sign in to your existing account.",
        { code: "DUPLICATE_CANONICAL_EMAIL" },
      );
    }
  } catch (authErr) {
    if (authErr instanceof HttpsError) throw authErr;
    if (authErr?.code !== "auth/user-not-found") {
      logger.warn("[EmailCheck] Auth lookup warning:", authErr?.message || authErr);
    }
  }

  return {
    available: true,
    normalizedEmail: emailCheck.normalizedEmail,
    canonicalEmail: emailCheck.canonicalEmail,
  };
});

/**
 * Seamlessly reconciles a Google OAuth sign-in / sign-up with any existing
 * PayWaka user account sharing the same canonical email (including email/password
 * users or Gmail dot-alias variants). Preserves the existing user's UID, wallet,
 * referrals, and roles instead of creating duplicate accounts.
 */
export const reconcileGoogleOAuthAccount = onCall({ cors: true }, async (request) => {
  const callerUid = request.auth?.uid;
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Authentication required to reconcile Google account.");
  }

  let callerRecord = null;
  try {
    callerRecord = await admin.auth().getUser(callerUid);
  } catch (err) {
    throw new HttpsError("not-found", "Authenticated account could not be resolved.");
  }

  const rawEmail = String(callerRecord?.email || request.data?.email || "").trim();
  const emailCheck = validateAndCanonicalizeEmail(rawEmail);
  if (!emailCheck.valid) {
    throw new HttpsError("invalid-argument", emailCheck.message, {
      code: emailCheck.code,
    });
  }

  const canonicalHash = computeCanonicalEmailHash(emailCheck.canonicalEmail);
  const callerProviders = Array.isArray(callerRecord.providerData)
    ? callerRecord.providerData.map((p) => p?.providerId).filter(Boolean)
    : [];
  const hasGoogleProvider = callerProviders.includes("google.com");

  // 1. Check if callerUid already has a Firestore profile
  const callerDocRef = db.collection("users").doc(callerUid);
  const callerDocSnap = await callerDocRef.get();
  if (callerDocSnap.exists) {
    const existingData = callerDocSnap.data() || {};
    await Promise.allSettled([
      db.collection("unique_emails").doc(canonicalHash).set(
        {
          uid: callerUid,
          canonicalEmail: emailCheck.canonicalEmail,
          rawEmail: emailCheck.normalizedEmail,
          domain: emailCheck.canonicalDomain,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
      callerDocRef.set(
        {
          canonicalEmail: existingData.canonicalEmail || emailCheck.canonicalEmail,
          canonicalEmailHash: existingData.canonicalEmailHash || canonicalHash,
          ...(hasGoogleProvider
            ? { authProviders: admin.firestore.FieldValue.arrayUnion("google.com") }
            : {}),
          ...(!existingData.userPhoto && callerRecord.photoURL
            ? { userPhoto: callerRecord.photoURL }
            : {}),
        },
        { merge: true },
      ),
    ]);
    return {
      status: "existing_same_uid",
      uid: callerUid,
      normalizedEmail: emailCheck.normalizedEmail,
      canonicalEmail: emailCheck.canonicalEmail,
    };
  }

  // 2. Locate any existing owner of this canonical email (unique_emails lock, users docs, or Auth primary email)
  let existingUid = null;
  const lockSnap = await db.collection("unique_emails").doc(canonicalHash).get();
  if (lockSnap.exists && lockSnap.data()?.uid && lockSnap.data().uid !== callerUid) {
    existingUid = lockSnap.data().uid;
  }

  if (!existingUid) {
    const [canonUsers, emailUsers, userEmailUsers] = await Promise.all([
      db.collection("users").where("canonicalEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
      db.collection("users").where("email", "==", emailCheck.canonicalEmail).limit(2).get(),
      db.collection("users").where("userEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
    ]);
    const matchDoc = [...canonUsers.docs, ...emailUsers.docs, ...userEmailUsers.docs].find(
      (d) => d.id !== callerUid,
    );
    if (matchDoc) {
      existingUid = matchDoc.id;
    }
  }

  if (!existingUid) {
    try {
      const authPrimary = await admin.auth().getUserByEmail(emailCheck.canonicalEmail);
      if (authPrimary && authPrimary.uid !== callerUid) {
        existingUid = authPrimary.uid;
      }
    } catch (authErr) {
      if (authErr?.code !== "auth/user-not-found") {
        logger.warn("[GoogleReconcile] Auth primary lookup warning:", authErr?.message || authErr);
      }
    }
  }

  // 3. Reconcile transient Google Auth UID into the existing PayWaka user account
  if (existingUid && existingUid !== callerUid) {
    if (!callerRecord.emailVerified && !hasGoogleProvider) {
      throw new HttpsError(
        "failed-precondition",
        "Your Google email must be verified before linking to an existing PayWaka account.",
      );
    }

    let existingAuth = null;
    try {
      existingAuth = await admin.auth().getUser(existingUid);
    } catch (lookupErr) {
      logger.warn("[GoogleReconcile] Existing Auth UID lookup failed:", lookupErr?.message || lookupErr);
    }

    // Delete transient Auth user first so no orphaned duplicate UID remains
    await admin.auth().deleteUser(callerUid).catch((delErr) => {
      logger.warn("[GoogleReconcile] Transient Auth delete warning:", delErr?.message || delErr);
    });

    if (existingAuth) {
      const authUpdates = {};
      if (!existingAuth.emailVerified) authUpdates.emailVerified = true;
      if (!existingAuth.displayName && callerRecord.displayName) {
        authUpdates.displayName = callerRecord.displayName;
      }
      if (!existingAuth.photoURL && callerRecord.photoURL) {
        authUpdates.photoURL = callerRecord.photoURL;
      }
      if (Object.keys(authUpdates).length > 0) {
        await admin.auth().updateUser(existingUid, authUpdates).catch((updErr) => {
          logger.warn("[GoogleReconcile] Auth update warning:", updErr?.message || updErr);
        });
      }
    }

    const existingUserRef = db.collection("users").doc(existingUid);
    const existingUserSnap = await existingUserRef.get();
    const existingUserData = existingUserSnap.exists ? existingUserSnap.data() || {} : {};

    const rawName = String(callerRecord.displayName || "").trim();
    const nameParts = rawName.split(/\s+/).filter(Boolean);

    await Promise.allSettled([
      db.collection("unique_emails").doc(canonicalHash).set(
        {
          uid: existingUid,
          canonicalEmail: emailCheck.canonicalEmail,
          rawEmail: existingUserData.userEmail || emailCheck.normalizedEmail,
          domain: emailCheck.canonicalDomain,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
      existingUserRef.set(
        {
          canonicalEmail: emailCheck.canonicalEmail,
          canonicalEmailHash: canonicalHash,
          authProviders: admin.firestore.FieldValue.arrayUnion("google.com"),
          ...(!existingUserData.userPhoto && callerRecord.photoURL
            ? { userPhoto: callerRecord.photoURL }
            : {}),
          ...(!existingUserData.firstName && nameParts[0] ? { firstName: nameParts[0] } : {}),
          ...(!existingUserData.lastName && nameParts.length > 1
            ? { lastName: nameParts.slice(1).join(" ") }
            : {}),
          lastLogin: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
      db.collection("admin_audit_logs").add({
        action: "GOOGLE_OAUTH_RECONCILED_EXISTING_ACCOUNT",
        targetUid: existingUid,
        reconciledFromUid: callerUid,
        canonicalEmailHash: canonicalHash,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }),
    ]);

    const customToken = await admin.auth().createCustomToken(existingUid, {
      reconciledProvider: "google.com",
    });

    return {
      status: "reconciled_existing",
      uid: existingUid,
      customToken,
      normalizedEmail: emailCheck.normalizedEmail,
      canonicalEmail: emailCheck.canonicalEmail,
    };
  }

  // 4. Brand-new Google user: safe to initialize users/{callerUid}
  return {
    status: "new_user",
    uid: callerUid,
    normalizedEmail: emailCheck.normalizedEmail,
    canonicalEmail: emailCheck.canonicalEmail,
    canonicalHash,
  };
});

export const requestEmailVerification = onCall(
  { cors: true, secrets: [RESEND_API_KEY] },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError(
        "unauthenticated",
        "Please sign in before requesting an email verification link.",
      );
    }

    const userRecord = await admin.auth().getUser(uid);
    if (!userRecord?.email) {
      throw new HttpsError(
        "failed-precondition",
        "This account does not have an email address attached.",
      );
    }

    if (userRecord.emailVerified) {
      return { status: "already_verified" };
    }

    const emailCheck = validateAndCanonicalizeEmail(userRecord.email, {
      allowPlusInCanonicalLookup: true,
    });
    if (!emailCheck.valid && emailCheck.code === "DISPOSABLE_EMAIL_FORBIDDEN") {
      throw new HttpsError("invalid-argument", emailCheck.message, {
        code: emailCheck.code,
      });
    }

    const nowMs = Date.now();
    const rateRef = db.collection("email_verification_rate_limits").doc(uid);
    const rateSnap = await rateRef.get();
    const rateData = rateSnap.exists ? rateSnap.data() || {} : {};

    const lastSentAt = Number(rateData.lastSentAt || 0);
    if (lastSentAt && nowMs - lastSentAt < EMAIL_VERIFY_COOLDOWN_MS) {
      const waitSec = Math.max(
        1,
        Math.ceil((EMAIL_VERIFY_COOLDOWN_MS - (nowMs - lastSentAt)) / 1000),
      );
      throw new HttpsError(
        "resource-exhausted",
        `Please wait ${waitSec}s before requesting another verification email.`,
      );
    }

    const recentTimestamps = (
      Array.isArray(rateData.recentTimestamps) ? rateData.recentTimestamps : []
    ).filter((ts) => Number.isFinite(Number(ts)) && nowMs - Number(ts) < EMAIL_VERIFY_WINDOW_MS);

    if (recentTimestamps.length >= EMAIL_VERIFY_MAX_PER_HOUR) {
      throw new HttpsError(
        "resource-exhausted",
        "Too many verification emails requested. Please try again in an hour.",
      );
    }

    recentTimestamps.push(nowMs);
    await rateRef.set(
      {
        uid,
        email: userRecord.email,
        lastSentAt: nowMs,
        recentTimestamps,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    const userSnap = await db.collection("users").doc(uid).get().catch(() => null);
    const userData = userSnap?.exists ? userSnap.data() || {} : {};
    const displayName =
      userData.firstName ||
      userData.userName ||
      userRecord.displayName ||
      userRecord.email.split("@")[0] ||
      "there";

    const appOrigin = resolveSafeAppOrigin(
      request.data?.origin || request.rawRequest?.headers?.origin,
    );
    const firebaseVerifyLink = await admin
      .auth()
      .generateEmailVerificationLink(userRecord.email, {
        url: `${appOrigin}/auth/login`,
      });
    const parsedLink = new URL(firebaseVerifyLink);
    const oobCode = parsedLink.searchParams.get("oobCode");
    if (!oobCode) {
      throw new HttpsError("internal", "Unable to generate verification token.");
    }

    const inAppVerifyUrl = `${appOrigin}/auth/action?mode=verifyEmail&oobCode=${encodeURIComponent(
      oobCode,
    )}`;

    const requestTime = new Date().toLocaleString("en-GB", {
      timeZone: "Africa/Lagos",
      dateStyle: "medium",
      timeStyle: "short",
    });

    const resend = getResendClient();
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";

    if (resend) {
      const { error } = await resend.emails.send({
        from: getResendFromAddress(),
        to: userRecord.email,
        subject: "Verify your PayWaka email address",
        html: getEmailVerificationHtml({
          displayName,
          email: userRecord.email,
          verificationUrl: inAppVerifyUrl,
          requestTime,
        }),
        attachments: [getPaywakaLogoAttachment()],
      });

      if (error) {
        logger.error("[EmailVerify] Resend error:", error);
        if (!isEmulator) {
          throw new HttpsError(
            "unavailable",
            "Unable to send verification email right now. Please try again shortly.",
          );
        }
      }
    } else if (!isEmulator) {
      throw new HttpsError("failed-precondition", "Email delivery service is not configured.");
    }

    if (isEmulator) {
      logger.info(`[EmailVerify Emulator Link] ${userRecord.email} -> ${inAppVerifyUrl}`);
    }

    return {
      status: "sent",
      cooldownSeconds: Math.ceil(EMAIL_VERIFY_COOLDOWN_MS / 1000),
    };
  },
);

// =============================================================================
// PADI — AI DISPUTE TRIAGE & PRODUCT FEEDBACK ENDPOINTS
// =============================================================================
let _padiService = null;
function getPadiService() {
  if (!_padiService) {
    _padiService = createPadiDisputeService({
      db,
      FLW_SECRET_KEY,
      verifyClubKonnectOrderStatus,
      refundPurchaseFundsCore: getCashbackService().refundPurchaseFundsCore,
      notifyUserSafe,
      getResendClient,
      getResendFromAddress,
      getPaywakaLogoAttachment,
      verifyAdmin,
      logger,
    });
  }
  return _padiService;
}

export const padiChat = onCall(
  {
    cors: true,
    enforceAppCheck: ENFORCE_APP_CHECK,
    secrets: [RESEND_API_KEY],
  },
  async (request) => {
    return await getPadiService().padiChatCore({
      uid: request.auth?.uid,
      data: request.data || {},
    });
  },
);

export const openDispute = onCall(
  {
    cors: true,
    enforceAppCheck: ENFORCE_APP_CHECK,
    secrets: [RESEND_API_KEY],
  },
  async (request) => {
    return await getPadiService().openDisputeCore({
      uid: request.auth?.uid,
      data: request.data || {},
    });
  },
);

export const recheckPendingDisputes = onSchedule(
  {
    schedule: "every 15 minutes",
    timeZone: "Africa/Lagos",
    secrets: [RESEND_API_KEY],
  },
  async () => {
    return await getPadiService().recheckPendingDisputesCore();
  },
);

export const onDisputeEscalated = onDocumentWritten(
  "disputes/{disputeId}",
  async (event) => {
    return await getPadiService().onDisputeEscalatedCore({
      disputeId: event.params.disputeId,
      beforeData: event.data?.before?.data() || null,
      afterData: event.data?.after?.data() || null,
    });
  },
);

export const adminResolveDispute = onCall(
  {
    cors: true,
    secrets: [RESEND_API_KEY],
  },
  async (request) => {
    const adminUid = await verifyAdmin(request, "disputes:resolve");
    return await getPadiService().adminResolveDisputeCore({
      adminUid,
      data: request.data || {},
    });
  },
);

export const adminListDisputes = onCall(
  { cors: true },
  async (request) => {
    await verifyAdmin(request, "disputes:read");
    return await getPadiService().adminListDisputesCore(request.data || {});
  },
);

export const submitFeedback = onCall(
  {
    cors: true,
    enforceAppCheck: ENFORCE_APP_CHECK,
  },
  async (request) => {
    return await getPadiService().submitFeedbackCore({
      uid: request.auth?.uid,
      data: request.data || {},
    });
  },
);

export const adminListFeedback = onCall(
  { cors: true },
  async (request) => {
    await verifyAdmin(request, "disputes:read");
    return await getPadiService().adminListFeedbackCore(request.data || {});
  },
);

export const adminUpdateFeedbackStatus = onCall(
  { cors: true },
  async (request) => {
    const adminUid = await verifyAdmin(request, "disputes:resolve");
    return await getPadiService().adminUpdateFeedbackStatusCore({
      adminUid,
      data: request.data || {},
    });
  },
);

export const weeklyDisputeReport = onSchedule(
  {
    schedule: "0 8 * * 1",
    timeZone: "Africa/Lagos",
    secrets: [RESEND_API_KEY],
  },
  async () => {
    return await getPadiService().weeklyDisputeReportCore();
  },
);


// =============================================================================
// ADMIN RBAC, USER COMPLIANCE, RECONCILIATION & SETTINGS ENDPOINTS
// =============================================================================

export const adminGetUserDetail = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "users:read");
  return await getAdminService().adminGetUserDetailCore({
    targetUid: request.data?.targetUid,
  });
});

export const adminSetUserRestrictions = onCall({ cors: true }, async (request) => {
  const adminUid = await verifyAdmin(request);
  return await getAdminService().adminSetUserRestrictionsCore({
    adminUid,
    adminRole: request._adminAuth?.adminRole,
    data: request.data || {},
  });
});

export const adminGetReconciliationQueue = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "reconciliation:read");
  return await getAdminService().adminGetReconciliationQueueCore();
});

export const adminListAdmins = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "team:manage");
  return await getAdminService().adminListAdminsCore();
});

export const adminGrantRole = onCall(
  { cors: true, secrets: [RESEND_API_KEY] },
  async (request) => {
    const adminUid = await verifyAdmin(request, "team:manage");
    return await getAdminService().adminGrantRoleCore({
      adminUid,
      data: request.data || {},
    });
  },
);

export const adminRevokeRole = onCall({ cors: true }, async (request) => {
  const adminUid = await verifyAdmin(request, "team:manage");
  return await getAdminService().adminRevokeRoleCore({
    adminUid,
    data: request.data || {},
  });
});

export const adminGetPlatformSettings = onCall({ cors: true }, async (request) => {
  await verifyAdmin(request, "settings:read");
  return await getAdminService().adminGetPlatformSettingsCore();
});

export const adminUpdatePlatformSettings = onCall({ cors: true }, async (request) => {
  const adminUid = await verifyAdmin(request, "settings:write");
  return await getAdminService().adminUpdatePlatformSettingsCore({
    adminUid,
    data: request.data || {},
  });
});
