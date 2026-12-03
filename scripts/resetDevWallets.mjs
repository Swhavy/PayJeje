#!/usr/bin/env node
/**
 * PayWaka Dev Wallet Reset & Unverified-PSA Audit Utility.
 *
 * Defaults to DRY-RUN mode (zero Firestore writes).
 * Reports:
 *   1. Test users who have a PSA/virtual account (`accountReference` / `accountNumber` / `barter_id`)
 *      without verified Tier 1 KYC (`kycTier < 1` or missing `private_kyc/{uid}.tier1Verified`).
 *   2. Legacy `users/{uid}/KYC/bvnGenerated` documents.
 *
 * Never prints raw BVN, NIN, DOB, or full account numbers.
 *
 * Usage:
 *   node scripts/resetDevWallets.mjs [--emulator]           # dry-run report only
 *   node scripts/resetDevWallets.mjs [--emulator] --apply   # deletes legacy bvnGenerated & resets kycTier=0
 */

import admin from "firebase-admin";
import { normalizeKycTier } from "../shared/kycTiers.js";

function parseArgs(argv) {
  let emulator = false;
  let apply = false;
  for (const arg of argv.slice(2)) {
    if (arg === "--emulator") emulator = true;
    if (arg === "--apply") apply = true;
  }
  return { emulator, apply };
}

function maskEmail(email) {
  const s = String(email || "").trim();
  const at = s.indexOf("@");
  if (at <= 1) return s ? `***${s.slice(at)}` : "none";
  return `${s.slice(0, 2)}***${s.slice(at)}`;
}

function maskAcct(acct) {
  const s = String(acct || "").trim();
  if (!s) return "none";
  if (s.length <= 4) return `***${s}`;
  return `***${s.slice(-4)}`;
}

export async function runResetDevWallets({ db, apply = false } = {}) {
  const usersSnap = await db.collection("users").get();

  const unverifiedPsaUsers = [];
  const legacyBvnDocs = [];
  let totalUnverifiedBalanceNaira = 0;

  for (const uDoc of usersSnap.docs) {
    const uid = uDoc.id;
    const uData = uDoc.data() || {};
    const hasPsa = Boolean(
      uData.accountReference || uData.accountNumber || uData.barter_id || uData.barterID,
    );
    const tier = normalizeKycTier(uData.kycTier);

    const [privateSnap, legacySnap] = await Promise.all([
      db.collection("private_kyc").doc(uid).get(),
      uDoc.ref.collection("KYC").doc("bvnGenerated").get(),
    ]);
    const isVerifiedInPrivate = privateSnap.exists && privateSnap.data()?.tier1Verified === true;
    const balance = Number(uData.walletBalance || 0);

    if (hasPsa && (tier < 1 || !isVerifiedInPrivate)) {
      totalUnverifiedBalanceNaira += balance;
      unverifiedPsaUsers.push({
        uid,
        emailMasked: maskEmail(uData.userEmail || uData.email),
        storedKycTier: tier,
        hasPrivateTier1: isVerifiedInPrivate,
        accountNumberMasked: maskAcct(uData.accountNumber),
        walletBalance: balance,
      });
    }

    if (legacySnap.exists) {
      legacyBvnDocs.push({
        uid,
        path: legacySnap.ref.path,
        emailMasked: maskEmail(uData.userEmail || uData.email),
      });
    }

    if (apply) {
      if (legacySnap.exists) {
        await legacySnap.ref.delete();
      }
      if (hasPsa && (tier < 1 || !isVerifiedInPrivate)) {
        await uDoc.ref.set(
          {
            kycTier: 0,
            kycStatus: "unverified",
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
    }
  }

  return {
    mode: apply ? "APPLY" : "DRY_RUN",
    scannedUsers: usersSnap.size,
    unverifiedPsaCount: unverifiedPsaUsers.length,
    totalUnverifiedBalanceNaira: Number(totalUnverifiedBalanceNaira.toFixed(2)),
    legacyBvnGeneratedCount: legacyBvnDocs.length,
    unverifiedPsaUsers,
    legacyBvnDocs,
  };
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());

if (isCli) {
  const { emulator, apply } = parseArgs(process.argv);
  if (emulator) {
    process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8085";
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
  }
  if (!admin.apps.length) {
    admin.initializeApp(
      emulator ? { projectId: process.env.GCLOUD_PROJECT || "vtu-site-43118" } : undefined,
    );
  }
  const db = admin.firestore();
  const report = await runResetDevWallets({ db, apply });
  console.log("=== PayWaka Dev Wallet Reset Report ===");
  console.log(JSON.stringify(report, null, 2));
  if (!apply) {
    console.log(
      "\n[DRY-RUN] No documents were modified. Re-run with --apply only after reviewing this report.",
    );
  }
}
