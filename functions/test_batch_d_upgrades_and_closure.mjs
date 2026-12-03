process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8085";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.GCLOUD_PROJECT = "vtu-site-43118";
process.env.FUNCTIONS_EMULATOR = "true";
process.env.PIN_PEPPER_SECRET_V1 = "dev_pepper_secret_v1_mock_value_for_testing_123456";
process.env.KYC_HASH_PEPPER = "dev_kyc_pepper_mock_value_for_testing_987654";
process.env.FLW_MSECRET_KEY = "FLWSECK_TEST-mock-key-for-emulator";
process.env.FLW_SECRET_KEY = "FLWSECK_TEST-mock-key-for-emulator";
process.env.FLW_WEBHOOK_HASH = "test_webhook_hash_secret";

import admin from "firebase-admin";
if (!admin.apps.length) {
  admin.initializeApp({
    projectId: "vtu-site-43118",
    storageBucket: "vtu-site-43118.appspot.com",
  });
}
const db = admin.firestore();

import { initializeApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  getStorage,
  connectStorageEmulator,
  ref,
  uploadBytes,
  getBytes,
} from "firebase/storage";
import { HttpsError } from "firebase-functions/v2/https";

import {
  getKycUpgradeService,
  getAccountClosureService,
  getLimitsEngine,
} from "./index.js";
import { computeKycIdHash } from "./compliance/kycService.js";
import { verifyUserPinCore } from "./index.js";

const clientApp = initializeApp(
  {
    apiKey: "fake-api-key-for-emulator",
    projectId: "vtu-site-43118",
    storageBucket: "vtu-site-43118.appspot.com",
  },
  "batch-d-client",
);
const clientAuth = getAuth(clientApp);
connectAuthEmulator(clientAuth, "http://127.0.0.1:9099", { disableWarnings: true });
const clientStorage = getStorage(clientApp);
connectStorageEmulator(clientStorage, "127.0.0.1", 9199);

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function assertRejects(promise, label, checkFn = null) {
  let caught = null;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  assert(Boolean(caught), `${label}: expected rejection, but succeeded`);
  if (checkFn) checkFn(caught);
}

async function assertRejectsCode(promise, expectedCode, label) {
  await assertRejects(promise, label, (caught) => {
    const actualCode = caught?.details?.code || caught?.code;
    assert(
      actualCode === expectedCode,
      `${label}: expected code ${expectedCode}, got ${actualCode} (${caught?.message})`,
    );
  });
}

async function runTest(name, fn) {
  process.stdout.write(`• Running: ${name}... `);
  try {
    await fn();
    console.log("PASSED");
    return true;
  } catch (err) {
    console.log(`FAILED: ${err.message}`);
    console.error(err);
    return false;
  }
}

async function ensureAuthUser(uid, { email, password = "Password123!" } = {}) {
  try {
    await admin.auth().createUser({
      uid,
      email: email || `${uid}@test.paywaka.local`,
      password,
      emailVerified: true,
      disabled: false,
    });
  } catch (e) {
    if (e?.code === "auth/uid-already-exists") {
      await admin.auth().updateUser(uid, {
        email: email || `${uid}@test.paywaka.local`,
        password,
        emailVerified: true,
        disabled: false,
      });
    } else {
      throw e;
    }
  }
}

async function seedTier1User(uid, { walletBalance = 0, cashbackBalance = 0, email } = {}) {
  const cleanEmail = email || `${uid}@test.paywaka.local`;
  await ensureAuthUser(uid, { email: cleanEmail });

  await Promise.all([
    db.collection("users").doc(uid).set({
      uid,
      userEmail: cleanEmail,
      firstName: "Ngozi",
      lastName: "Adeyemi",
      userName: uid,
      kycTier: 1,
      kycStatus: "verified",
      accountReference: `PSA_${uid}`,
      accountNumber: "9005551234",
      walletBalance,
      walletBalanceKobo: Math.round(walletBalance * 100),
      cashbackBalance,
      cashbackBalanceKobo: Math.round(cashbackBalance * 100),
      status: "Active",
      withdrawalsLocked: false,
      hasTransactionPin: false,
    }),
    db.collection("private_kyc").doc(uid).set({
      tier1Verified: true,
      idType: "BVN",
      idHash: computeKycIdHash("BVN", "22200011122", process.env.KYC_HASH_PEPPER),
      maskedLast4: "***1122",
      verifiedFirstName: "Ngozi",
      verifiedLastName: "Adeyemi",
    }),
  ]);
}

async function seedAdminUser(uid, adminRole) {
  await ensureAuthUser(uid);
  await db.collection("users").doc(uid).set({
    uid,
    userEmail: `${uid}@test.paywaka.local`,
    firstName: "Compliance",
    lastName: adminRole,
    adminRole,
    status: "Active",
    kycTier: 1,
  });
}

async function main() {
  console.log("\n=== PayWaka Batch D Emulator Tests ===\n");
  await db.collection("system_settings").doc("features").set(
    { walletEnabled: true, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true },
  );
  const existingUpgradeSnap = await db.collection("kyc_upgrade_requests").limit(50).get();
  if (!existingUpgradeSnap.empty) {
    const clearBatch = db.batch();
    existingUpgradeSnap.docs.forEach((d) => clearBatch.delete(d.ref));
    await clearBatch.commit();
  }
  let passed = 0;
  let total = 0;

  // Test 1: Private Cloud Storage Rules enforce write-only by owner & read-only by compliance:read admins
  total++;
  if (
    await runTest("1. storage.rules blocks non-compliance reads and cross-UID uploads; allows compliance:read admins", async () => {
      const ownerUid = "usr_d_storage_owner";
      const otherUid = "usr_d_storage_other";
      const merchOpsUid = "adm_d_merch_ops";
      const supportAdminUid = "adm_d_support";

      await Promise.all([
        seedTier1User(ownerUid),
        seedTier1User(otherUid),
        seedAdminUser(merchOpsUid, "merchant_ops"),
        seedAdminUser(supportAdminUid, "support_admin"),
      ]);

      const ownerPath = `kyc_documents/${ownerUid}/req_storage_1/gov_id.jpg`;
      const sampleBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02]);

      // Owner can upload to own folder
      await signInWithCustomToken(clientAuth, await admin.auth().createCustomToken(ownerUid));
      await uploadBytes(ref(clientStorage, ownerPath), sampleBytes, { contentType: "image/jpeg" });

      // Owner cannot read back private KYC document directly
      await assertRejects(getBytes(ref(clientStorage, ownerPath)), "Owner direct Storage read denied");

      // Owner cannot upload into another UID's folder
      await assertRejects(
        uploadBytes(ref(clientStorage, `kyc_documents/${otherUid}/req_x/gov_id.jpg`), sampleBytes, {
          contentType: "image/jpeg",
        }),
        "Cross-UID Storage upload denied",
      );
      await signOut(clientAuth);

      // Other user cannot read owner's upload
      await signInWithCustomToken(clientAuth, await admin.auth().createCustomToken(otherUid));
      await assertRejects(getBytes(ref(clientStorage, ownerPath)), "Other user Storage read denied");
      await signOut(clientAuth);

      // merchant_ops admin lacks compliance:read -> denied
      await signInWithCustomToken(clientAuth, await admin.auth().createCustomToken(merchOpsUid));
      await assertRejects(getBytes(ref(clientStorage, ownerPath)), "merchant_ops Storage read denied");
      await signOut(clientAuth);

      // support_admin has compliance:read -> allowed
      await signInWithCustomToken(clientAuth, await admin.auth().createCustomToken(supportAdminUid));
      const downloaded = await getBytes(ref(clientStorage, ownerPath));
      assert(downloaded.byteLength === sampleBytes.byteLength, "support_admin read uploaded bytes cleanly");
      await signOut(clientAuth);
    })
  ) {
    passed++;
  }

  // Test 2: submitKycUpgradeRequest enforces Tier 1, storage path ownership, and never stores raw NIN
  total++;
  if (
    await runTest("2. submitKycUpgradeRequest enforces Tier 1 & hashes/masks NIN exclusively in private_kyc", async () => {
      const tier0Uid = "usr_d_tier0";
      await ensureAuthUser(tier0Uid);
      await db.collection("users").doc(tier0Uid).set({
        uid: tier0Uid,
        userEmail: `${tier0Uid}@test.paywaka.local`,
        kycTier: 0,
        status: "Active",
      });

      const service = getKycUpgradeService({ sendUpgradeEmailFn: async () => ({ sent: true }) });
      await assertRejectsCode(
        service.submitKycUpgradeRequestCore({
          uid: tier0Uid,
          payload: {
            targetTier: 2,
            nin: "71234567890",
            govIdType: "NIN_SLIP",
            residentialAddress: "14 Example Crescent, Abuja",
            govIdPath: `kyc_documents/${tier0Uid}/req_t0/gov_id.jpg`,
            proofOfAddressPath: `kyc_documents/${tier0Uid}/req_t0/addr.pdf`,
          },
        }),
        "TIER_1_REQUIRED",
        "Tier 0 blocked from Tier 2 upgrade",
      );

      const tier1Uid = "usr_d_tier1_up";
      await seedTier1User(tier1Uid);
      const rawNin = "71234569988";

      // Cross-UID storage path rejected
      await assertRejectsCode(
        service.submitKycUpgradeRequestCore({
          uid: tier1Uid,
          payload: {
            targetTier: 2,
            nin: rawNin,
            govIdType: "DRIVERS_LICENSE",
            residentialAddress: "14 Example Crescent, Abuja",
            govIdPath: `kyc_documents/someone_else/req_1/gov_id.jpg`,
            proofOfAddressPath: `kyc_documents/${tier1Uid}/req_1/addr.pdf`,
          },
        }),
        "invalid-argument",
        "Cross-UID document path rejected",
      );

      const submitRes = await service.submitKycUpgradeRequestCore({
        uid: tier1Uid,
        payload: {
          requestId: "req_tier2_001",
          targetTier: 2,
          nin: rawNin,
          govIdType: "DRIVERS_LICENSE",
          residentialAddress: "14 Example Crescent, Wuse, Abuja",
          govIdPath: `kyc_documents/${tier1Uid}/req_tier2_001/gov_id.jpg`,
          proofOfAddressPath: `kyc_documents/${tier1Uid}/req_tier2_001/proof_addr.pdf`,
        },
      });
      assert(submitRes.status === "pending_review", "Tier 2 submission queued as pending_review");
      assert(submitRes.verificationMode === "manual_review", "Uses manual_review mode cleanly");

      const [reqSnap, privateSnap, userSnap] = await Promise.all([
        db.collection("kyc_upgrade_requests").doc("req_tier2_001").get(),
        db.collection("private_kyc").doc(tier1Uid).get(),
        db.collection("users").doc(tier1Uid).get(),
      ]);

      const reqJson = JSON.stringify(reqSnap.data());
      const userJson = JSON.stringify(userSnap.data());
      const privJson = JSON.stringify(privateSnap.data());
      assert(!reqJson.includes(rawNin), "Raw NIN must NEVER appear in kyc_upgrade_requests");
      assert(!userJson.includes(rawNin), "Raw NIN must NEVER appear in users/{uid}");
      assert(!privJson.includes(rawNin), "Raw NIN must NEVER appear in private_kyc/{uid}");
      assert(privateSnap.data().ninMaskedLast4 === "***9988", "Masked NIN last4 saved");
      assert(typeof privateSnap.data().ninHash === "string" && privateSnap.data().ninHash.length === 64, "HMAC NIN hash saved");
    })
  ) {
    passed++;
  }

  // Test 3: Only compliance:manage can approve; approval raises limits immediately & sets pending_flutterwave_sync
  total++;
  if (
    await runTest("3. Only compliance:manage approves/rejects; approval raises limits immediately & audits", async () => {
      const uid = "usr_d_tier1_up";
      const sentEmails = [];
      const service = getKycUpgradeService({
        sendUpgradeEmailFn: async (mail) => {
          sentEmails.push(mail);
          return { sent: true };
        },
      });

      // Confirm Tier 1 user currently fails ₦120,000 single limit
      const limitsEngine = getLimitsEngine();
      await assertRejectsCode(
        db.runTransaction(async (t) => {
          const userRef = db.collection("users").doc(uid);
          const [userDoc, limitCtx] = await Promise.all([
            t.get(userRef),
            limitsEngine.readLimitContextTx(t, { uid }),
          ]);
          limitsEngine.assertAndRecordOutgoingLimitTx(t, {
            uid,
            userData: userDoc.data(),
            amountKobo: 120000 * 100,
            txType: "WITHDRAWAL",
            limitCtx,
          });
        }),
        "LIMIT_SINGLE",
        "Tier 1 rejects ₦120,000 outflow before approval",
      );

      // support_admin & readonly_auditor CANNOT approve
      for (const nonManagerRole of ["support_admin", "finance_admin", "readonly_auditor"]) {
        await assertRejectsCode(
          service.adminReviewKycUpgradeCore({
            adminUid: `adm_${nonManagerRole}`,
            adminRole: nonManagerRole,
            requestId: "req_tier2_001",
            decision: "approve",
            note: "Attempting approval without compliance:manage",
          }),
          "permission-denied",
          `${nonManagerRole} denied compliance:manage action`,
        );
      }

      // Blank note rejected
      await assertRejectsCode(
        service.adminReviewKycUpgradeCore({
          adminUid: "adm_super",
          adminRole: "super_admin",
          requestId: "req_tier2_001",
          decision: "approve",
          note: " ",
        }),
        "invalid-argument",
        "Blank review note rejected",
      );

      // super_admin approves Tier 2
      const approveRes = await service.adminReviewKycUpgradeCore({
        adminUid: "adm_super",
        adminRole: "super_admin",
        requestId: "req_tier2_001",
        decision: "approve",
        note: "Verified NIN slip matches BVN and utility bill address.",
      });
      assert(approveRes.status === "approved", "Request approved");
      assert(approveRes.targetTier === 2, "Target tier set to 2");
      assert(
        approveRes.flutterwaveSyncStatus === "pending_flutterwave_sync",
        "Marked pending_flutterwave_sync by isolated sync helper",
      );

      // Verify limits raised immediately (₦120,000 now succeeds under Tier 2 ₦200k single limit)
      await db.runTransaction(async (t) => {
        const userRef = db.collection("users").doc(uid);
        const [userDoc, limitCtx] = await Promise.all([
          t.get(userRef),
          limitsEngine.readLimitContextTx(t, { uid }),
        ]);
        const recorded = limitsEngine.assertAndRecordOutgoingLimitTx(t, {
          uid,
          userData: userDoc.data(),
          amountKobo: 120000 * 100,
          txType: "WITHDRAWAL",
          limitCtx,
        });
        assert(recorded.tier === 2, "Transaction limit enforcement recognized Tier 2 immediately");
      });

      assert(sentEmails.length === 1 && sentEmails[0].approved === true, "Approval email triggered");

      const reqSnap = await db.collection("kyc_upgrade_requests").doc("req_tier2_001").get();
      assert(reqSnap.data().flutterwaveSyncStatus === "pending_flutterwave_sync", "DB stores pending_flutterwave_sync");

      const auditSnap = await db
        .collection("admin_audit_logs")
        .where("requestId", "==", "req_tier2_001")
        .limit(1)
        .get();
      assert(!auditSnap.empty && auditSnap.docs[0].data().action === "KYC_UPGRADE_APPROVED", "Audit log recorded");

      // Also test Tier 3 rejection preserves Tier 2 and emails reason
      await service.submitKycUpgradeRequestCore({
        uid,
        payload: {
          requestId: "req_tier3_reject_001",
          targetTier: 3,
          nin: "71234569988",
          govIdType: "DRIVERS_LICENSE",
          residentialAddress: "14 Example Crescent, Wuse, Abuja",
          govIdPath: `kyc_documents/${uid}/req_tier3_reject_001/gov_id.jpg`,
          proofOfAddressPath: `kyc_documents/${uid}/req_tier3_reject_001/proof_addr.pdf`,
          utilityBillPath: `kyc_documents/${uid}/req_tier3_reject_001/utility.pdf`,
          selfieLivenessPath: `kyc_documents/${uid}/req_tier3_reject_001/selfie.mp4`,
        },
      });
      const rejectRes = await service.adminReviewKycUpgradeCore({
        adminUid: "adm_super",
        adminRole: "super_admin",
        requestId: "req_tier3_reject_001",
        decision: "reject",
        note: "Selfie lighting too dark; please retake holding your ID.",
      });
      assert(rejectRes.status === "rejected", "Tier 3 rejection succeeded");
      const userAfterReject = await db.collection("users").doc(uid).get();
      assert(userAfterReject.data().kycTier === 2, "Tier stays 2 on rejection");
      assert(sentEmails.length === 2 && sentEmails[1].approved === false, "Rejection email triggered");
    })
  ) {
    passed++;
  }

  // Test 4: requestAccountClosure blocks non-zero balance, disables login, preserves records with 5-year retention
  total++;
  if (
    await runTest("4. requestAccountClosure blocks non-zero balance, disables auth on ₦0, and preserves records", async () => {
      const uidFunded = "usr_d_close_funded";
      await seedTier1User(uidFunded, { walletBalance: 500, cashbackBalance: 0 });

      const closureSvc = getAccountClosureService({
        verifyUserPinCore,
        sendClosureEmailFn: async () => ({ sent: true }),
      });

      await assertRejectsCode(
        closureSvc.requestAccountClosureCore({
          uid: uidFunded,
          payload: { confirmText: "CLOSE", reason: "Testing funded block" },
          skipPinCheck: true,
        }),
        "NON_ZERO_BALANCE",
        "Non-zero wallet balance blocked from closing",
      );

      // Seed cashback-only non-zero user -> also blocked
      const uidCashback = "usr_d_close_cb";
      await seedTier1User(uidCashback, { walletBalance: 0, cashbackBalance: 200 });
      await assertRejectsCode(
        closureSvc.requestAccountClosureCore({
          uid: uidCashback,
          payload: { confirmText: "CLOSE" },
          skipPinCheck: true,
        }),
        "NON_ZERO_BALANCE",
        "Non-zero cashback balance blocked from closing",
      );

      // Seed zero-balance user with historical ledger record
      const uidZero = "usr_d_close_zero";
      const zeroEmail = "closed.zero@test.paywaka.local";
      await seedTier1User(uidZero, { walletBalance: 0, cashbackBalance: 0, email: zeroEmail });
      await db
        .collection("users")
        .doc(uidZero)
        .collection("Transactions")
        .doc("pwk_hist_001")
        .set({ reference: "pwk_hist_001", amount: 5000, status: "SUCCESSFUL" });

      const closeRes = await closureSvc.requestAccountClosureCore({
        uid: uidZero,
        payload: { confirmText: "CLOSE", reason: "No longer needed" },
        skipPinCheck: true,
      });
      assert(closeRes.status === "closed", "Zero-balance closure succeeded");

      // Auth disabled: signInWithEmailAndPassword MUST fail
      await assertRejects(
        signInWithEmailAndPassword(clientAuth, zeroEmail, "Password123!"),
        "Closed user sign-in rejected by Auth",
        (err) => {
          assert(
            err?.code === "auth/user-disabled",
            `Expected auth/user-disabled, got ${err?.code}`,
          );
        },
      );

      // Records preserved + retentionUntil ~ 5 years out
      const [userSnap, privSnap, txSnap, auditSnap] = await Promise.all([
        db.collection("users").doc(uidZero).get(),
        db.collection("private_kyc").doc(uidZero).get(),
        db.collection("users").doc(uidZero).collection("Transactions").doc("pwk_hist_001").get(),
        db.collection("admin_audit_logs").where("targetUid", "==", uidZero).limit(1).get(),
      ]);

      assert(userSnap.exists && userSnap.data().status === "Closed", "User doc preserved with status=Closed");
      assert(userSnap.data().withdrawalsLocked === true, "withdrawalsLocked=true on closed account");
      const retentionDate = new Date(userSnap.data().retentionUntilIso);
      const closedDate = new Date(userSnap.data().closedAtIso);
      assert(
        retentionDate.getUTCFullYear() - closedDate.getUTCFullYear() === 5,
        "retentionUntil set to +5 years",
      );
      assert(privSnap.exists, "private_kyc record preserved");
      assert(txSnap.exists, "Transaction ledger record preserved");
      assert(!auditSnap.empty && auditSnap.docs[0].data().action === "ACCOUNT_SOFT_CLOSED", "Closure audit log preserved");
    })
  ) {
    passed++;
  }

  console.log(`\nBatch D Summary: ${passed}/${total} tests passed.`);
  if (passed !== total) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal Batch D test failure:", err);
  process.exit(1);
});
