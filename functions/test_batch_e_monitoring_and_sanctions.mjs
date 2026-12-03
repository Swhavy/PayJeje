process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8085";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.GCLOUD_PROJECT = "vtu-site-43118";
process.env.FUNCTIONS_EMULATOR = "true";
process.env.PIN_PEPPER_SECRET_V1 = "dev_pepper_secret_v1_mock_value_for_testing_123456";
process.env.KYC_HASH_PEPPER = "dev_kyc_pepper_mock_value_for_testing_987654";
process.env.FLW_MSECRET_KEY = "FLWSECK_TEST-mock-key-for-emulator";
process.env.FLW_SECRET_KEY = "FLWSECK_TEST-mock-key-for-emulator";
process.env.FLW_WEBHOOK_HASH = "test_webhook_hash_secret";

import admin from "firebase-admin";
if (!admin.apps.length) {
  admin.initializeApp({ projectId: "vtu-site-43118" });
}
const db = admin.firestore();

import { HttpsError } from "firebase-functions/v2/https";
import {
  getMonitoringService,
  getSanctionsService,
  getKycService,
} from "./index.js";
import { computeKycIdHash } from "./compliance/kycService.js";
import { syncSanctionsList } from "../scripts/syncSanctionsList.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function assertRejectsCode(promise, expectedCode, label) {
  let caught = null;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  assert(Boolean(caught), `${label}: expected rejection with ${expectedCode}, but succeeded`);
  const actualCode = caught?.details?.code || caught?.code;
  assert(
    actualCode === expectedCode,
    `${label}: expected code ${expectedCode}, got ${actualCode} (${caught?.message})`,
  );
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

async function clearCollection(name) {
  const snap = await db.collection(name).limit(200).get();
  if (snap.empty) return;
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

async function seedBasicUser(uid, extra = {}) {
  await db.collection("users").doc(uid).set({
    uid,
    userEmail: `${uid}@test.paywaka.local`,
    firstName: extra.firstName || "Seeded",
    lastName: extra.lastName || "User",
    userName: uid,
    userPhone: extra.userPhone || "08011112222",
    kycTier: extra.kycTier ?? 1,
    status: "Active",
    withdrawalsLocked: false,
    ...extra,
  });
}

async function assertNoComplianceNotifications(uid, message) {
  const snap = await db.collection("users").doc(uid).collection("notifications").get();
  const nonSignup = snap.docs.filter(
    (d) => !(d.data()?.title === "Welcome to PayWaka!" && d.data()?.category === "system"),
  );
  assert(nonSignup.length === 0, message);
}

async function main() {
  console.log("\n=== PayWaka Batch E Emulator Tests ===\n");
  await db.collection("system_settings").doc("features").set(
    { walletEnabled: true, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true },
  );
  let passed = 0;
  let total = 0;

  await Promise.all([
    clearCollection("compliance_flags"),
    clearCollection("device_registry"),
    clearCollection("sanctions_entries"),
  ]);

  // Test 1: LINKED_ACCOUNTS (shared device >= 3 UIDs + shared KYC idHash/phone) with ZERO user notifications
  total++;
  if (
    await runTest("1. LINKED_ACCOUNTS fires on 3+ shared devices and shared KYC ID/phone without notifying user", async () => {
      const monitor = getMonitoringService();
      const sharedInstall = "device-install-shared-9999";
      const sharedUa = "Mozilla/5.0 TestAgent";

      for (const uid of ["usr_e_dev1", "usr_e_dev2", "usr_e_dev3"]) {
        await seedBasicUser(uid, { userPhone: `0809000000${uid.slice(-1)}` });
        await monitor.recordAuthDeviceSessionCore({
          uid,
          installId: sharedInstall,
          userAgent: sharedUa,
          isInitialSignup: false,
        });
      }

      const devFlags = await db
        .collection("compliance_flags")
        .where("uid", "==", "usr_e_dev3")
        .where("type", "==", "LINKED_ACCOUNTS")
        .get();
      assert(!devFlags.empty, "LINKED_ACCOUNTS flag created when 3rd UID shares device");
      assert(devFlags.docs[0].data().details.sharedUidCount === 3, "Shared UID count recorded");

      // Zero compliance notifications written to user
      await assertNoComplianceNotifications(
        "usr_e_dev3",
        "Anti-tipping-off: zero notifications written for device LINKED_ACCOUNTS",
      );

      // Also verify unseen device stamps lastNewDeviceLoginAtMs
      const dev1After = await monitor.recordAuthDeviceSessionCore({
        uid: "usr_e_dev1",
        installId: "brand-new-install-8888",
        userAgent: sharedUa,
        isInitialSignup: false,
      });
      assert(dev1After.isNewDevice === true, "Unseen device recognized");
      const u1Doc = await db.collection("users").doc("usr_e_dev1").get();
      assert(Number(u1Doc.data().lastNewDeviceLoginAtMs || 0) > 0, "lastNewDeviceLoginAtMs stamped");

      // Shared KYC idHash check
      const sharedIdHash = computeKycIdHash("BVN", "22288899900", process.env.KYC_HASH_PEPPER);
      await db.collection("private_kyc").doc("usr_e_kyc_a").set({ idHash: sharedIdHash });
      await seedBasicUser("usr_e_kyc_b", { userPhone: "08090000001" }); // shares phone with usr_e_dev1 too

      const kycLinkRes = await monitor.checkLinkedAccountsOnKycCore({
        uid: "usr_e_kyc_b",
        idHash: sharedIdHash,
        normalizedPhone: "08090000001",
      });
      assert(kycLinkRes.flagged === true, "Shared KYC ID hash + phone triggers LINKED_ACCOUNTS");
      await assertNoComplianceNotifications(
        "usr_e_kyc_b",
        "Anti-tipping-off: zero notifications written for KYC LINKED_ACCOUNTS",
      );
    })
  ) {
    passed++;
  }

  // Test 2: TAKEOVER_SIGNAL within 60m of PIN reset / new device login + context-only name mismatch
  total++;
  if (
    await runTest("2. TAKEOVER_SIGNAL fires within 60m with name mismatch context; name mismatch alone never flags", async () => {
      const monitor = getMonitoringService();
      const nowMs = Date.now();

      // User with NO recent PIN reset or new device login + mismatched withdrawal name -> NO flag
      await seedBasicUser("usr_e_calm", {
        lastPinResetAtMs: nowMs - 3 * 60 * 60 * 1000,
        lastNewDeviceLoginAtMs: nowMs - 3 * 60 * 60 * 1000,
      });
      const calmRes = await monitor.checkTakeoverSignalCore({
        uid: "usr_e_calm",
        txType: "WITHDRAWAL",
        reference: "pwk_calm_1",
        amountNaira: 15000,
        nameMatchesUser: false,
        nowMs,
      });
      assert(calmRes.flagged === false, "Name mismatch outside 60m window MUST NOT create standalone flag");

      // User with recent PIN reset (10m ago) + name mismatch -> P0 TAKEOVER_SIGNAL with context
      await seedBasicUser("usr_e_takeover", {
        lastPinResetAtMs: nowMs - 10 * 60 * 1000,
      });
      const takeoverRes = await monitor.checkTakeoverSignalCore({
        uid: "usr_e_takeover",
        txType: "WITHDRAWAL",
        reference: "pwk_takeover_1",
        amountNaira: 40000,
        nameMatchesUser: false,
        nowMs,
      });
      assert(takeoverRes.flagged === true, "Takeover flag fired within 60m of PIN reset");

      const flagSnap = await db.collection("compliance_flags").doc(takeoverRes.flagId).get();
      assert(flagSnap.data().type === "TAKEOVER_SIGNAL", "Flag type is TAKEOVER_SIGNAL");
      assert(flagSnap.data().severity === "P0", "Elevated to P0 with name mismatch context");
      assert(flagSnap.data().hasWithdrawalNameMismatch === true, "Name mismatch attached as context");

      await assertNoComplianceNotifications(
        "usr_e_takeover",
        "Anti-tipping-off: zero notifications on TAKEOVER_SIGNAL",
      );
    })
  ) {
    passed++;
  }

  // Test 3: PASS_THROUGH daily scan flags rapid deposit->withdrawal user without <2 bills, skips normal user
  total++;
  if (
    await runTest("3. PASS_THROUGH scan flags rapid 80% deposit-withdrawal cycles with <2 bills and skips bill payers", async () => {
      const monitor = getMonitoringService();
      const nowMs = Date.now();
      await seedBasicUser("usr_e_pt_suspect");
      await seedBasicUser("usr_e_pt_normal");

      const writeTx = async (id, data) =>
        db.collection("Transactions").doc(id).set({
          tx_ref: id,
          reference: id,
          ...data,
        });

      // Suspect: 3 cycles in last 3 days, 1 bill purchase (<2)
      for (let i = 1; i <= 3; i++) {
        const depTime = new Date(nowMs - (4 - i) * 24 * 60 * 60 * 1000).toISOString();
        const wdTime = new Date(nowMs - (4 - i) * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000).toISOString();
        await writeTx(`tx_pt_dep_${i}`, {
          uid: "usr_e_pt_suspect",
          transactionType: "deposit",
          category: "Wallet Funding",
          type: "inflow",
          amount: 20000,
          status: "SUCCESSFUL",
          created_at: depTime,
        });
        await writeTx(`tx_pt_wd_${i}`, {
          uid: "usr_e_pt_suspect",
          senderUid: "usr_e_pt_suspect",
          transactionType: "withdrawal",
          category: "Withdrawal",
          type: "outflow",
          amount: 18000, // 90% >= 80%
          status: "SUCCESSFUL",
          created_at: wdTime,
        });
      }
      await writeTx("tx_pt_bill_suspect_1", {
        uid: "usr_e_pt_suspect",
        category: "Airtime",
        type: "debit",
        amount: 500,
        status: "SUCCESSFUL",
        created_at: new Date(nowMs - 10 * 60 * 60 * 1000).toISOString(),
      });

      // Normal bill payer: same 3 cycles BUT 2 completed bill purchases -> NOT flagged
      for (let i = 1; i <= 3; i++) {
        const depTime = new Date(nowMs - (4 - i) * 24 * 60 * 60 * 1000).toISOString();
        const wdTime = new Date(nowMs - (4 - i) * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000).toISOString();
        await writeTx(`tx_norm_dep_${i}`, {
          uid: "usr_e_pt_normal",
          transactionType: "deposit",
          category: "Wallet Funding",
          type: "inflow",
          amount: 20000,
          status: "SUCCESSFUL",
          created_at: depTime,
        });
        await writeTx(`tx_norm_wd_${i}`, {
          uid: "usr_e_pt_normal",
          senderUid: "usr_e_pt_normal",
          transactionType: "withdrawal",
          category: "Withdrawal",
          type: "outflow",
          amount: 18000,
          status: "SUCCESSFUL",
          created_at: wdTime,
        });
      }
      await writeTx("tx_norm_bill_1", {
        uid: "usr_e_pt_normal",
        category: "Data",
        type: "debit",
        amount: 1000,
        status: "SUCCESSFUL",
        created_at: new Date(nowMs - 12 * 60 * 60 * 1000).toISOString(),
      });
      await writeTx("tx_norm_bill_2", {
        uid: "usr_e_pt_normal",
        category: "Electricity",
        type: "debit",
        amount: 5000,
        status: "SUCCESSFUL",
        created_at: new Date(nowMs - 6 * 60 * 60 * 1000).toISOString(),
      });

      const scanRes = await monitor.runPassThroughMonitoringCore({ nowMs });
      assert(scanRes.flaggedUids.includes("usr_e_pt_suspect"), "Suspect flagged for PASS_THROUGH");
      assert(!scanRes.flaggedUids.includes("usr_e_pt_normal"), "Normal bill payer excluded");

      await assertNoComplianceNotifications(
        "usr_e_pt_suspect",
        "Anti-tipping-off: zero notifications on PASS_THROUGH",
      );
    })
  ) {
    passed++;
  }

  // Test 4: Sanctions ingestion, Tier 1 KYC Exact vs Name-Only screening, and Quarterly dobHash re-screen
  total++;
  if (
    await runTest("4. Sanctions screening auto-locks exact Name+DOB match, flags name-only, and matches quarterly via dobHash", async () => {
      const ingestDry = await syncSanctionsList({
        db,
        admin,
        records: [
          {
            externalId: "NG-001",
            primaryName: "Ibrahim Zarumi Kano",
            aliases: ["Ibrahim Kano"],
            dobs: ["1981-06-15"],
            listSource: "NIGERIA_SANCTIONS",
          },
          {
            externalId: "UN-002",
            primaryName: "Musa Bello Sokoto",
            dobs: ["1976-11-22"],
            listSource: "UN_CONSOLIDATED",
          },
        ],
        apply: false,
      });
      assert(ingestDry.dryRun === true && ingestDry.parsedCount === 2, "Dry run parsed 2 entries");

      await syncSanctionsList({
        db,
        admin,
        records: [
          {
            externalId: "NG-001",
            primaryName: "Ibrahim Zarumi Kano",
            aliases: ["Ibrahim Kano"],
            dobs: ["1981-06-15"],
            listSource: "NIGERIA_SANCTIONS",
          },
          {
            externalId: "UN-002",
            primaryName: "Musa Bello Sokoto",
            dobs: ["1976-11-22"],
            listSource: "UN_CONSOLIDATED",
          },
        ],
        apply: true,
      });

      const officerAlerts = [];
      const monitor = getMonitoringService();
      const sanctionsSvc = getSanctionsService({
        monitoringService: monitor,
        sendSanctionsAlertEmailFn: async (alert) => {
          officerAlerts.push(alert);
          return { sent: true };
        },
      });

      // Exact match via Tier 1 KYC completion
      const exactUid = "usr_e_sanc_exact";
      await seedBasicUser(exactUid, {
        firstName: "Ibrahim",
        lastName: "Kano",
        kycTier: 0,
        withdrawalsLocked: false,
      });
      await db.collection("kyc_verifications").doc("ref_sanc_exact").set({
        reference: "ref_sanc_exact",
        uid: exactUid,
        idType: "BVN",
        idHash: computeKycIdHash("BVN", "22299900011", process.env.KYC_HASH_PEPPER),
        maskedLast4: "***0011",
        submittedFirstName: "Ibrahim",
        submittedLastName: "Kano",
        submittedDob: "1981-06-15",
        submittedPhone: "08012340011",
        status: "PENDING_CONSENT",
      });

      const kycSvc = getKycService({
        sanctionsService: sanctionsSvc,
        monitoringService: monitor,
        fetchFn: async (url) => {
          if (url.includes("/bvn/verifications/")) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                status: "success",
                data: {
                  status: "COMPLETED",
                  first_name: "Ibrahim",
                  middle_name: "Zarumi",
                  last_name: "Kano",
                  date_of_birth: "1981-06-15",
                },
              }),
            };
          }
          // Skip real FLW PSA API in test by returning 401 cleanly (KYC completes before wallet step)
          return { ok: false, status: 401, json: async () => ({ status: "error", message: "mock" }) };
        },
      });

      await kycSvc.completeTier1KycCore({ uid: exactUid, reference: "ref_sanc_exact" });

      const lockedUser = await db.collection("users").doc(exactUid).get();
      assert(lockedUser.data().withdrawalsLocked === true, "Exact sanctions match MUST set withdrawalsLocked=true");
      assert(lockedUser.data().sanctionsReviewRequired === true, "sanctionsReviewRequired=true set");
      assert(officerAlerts.length === 1 && officerAlerts[0].uid === exactUid, "Officer alert email triggered");

      await assertNoComplianceNotifications(
        exactUid,
        "Anti-tipping-off: zero notifications sent to flagged user",
      );

      // Name-only match (different DOB) -> flag ONLY, NOT locked
      const nameOnlyUid = "usr_e_sanc_nameonly";
      await seedBasicUser(nameOnlyUid, { firstName: "Ibrahim", lastName: "Kano", withdrawalsLocked: false });
      const nameOnlyRes = await sanctionsSvc.screenUserForSanctionsCore({
        uid: nameOnlyUid,
        firstName: "Ibrahim",
        lastName: "Kano",
        dob: "1994-12-01",
        source: "tier1_kyc",
      });
      assert(nameOnlyRes.matched === true && nameOnlyRes.flagType === "SANCTIONS_POSSIBLE_MATCH", "Name-only flagged SANCTIONS_POSSIBLE_MATCH");
      assert(nameOnlyRes.autoLocked === false, "Name-only match does NOT auto-lock");
      const nameOnlyUser = await db.collection("users").doc(nameOnlyUid).get();
      assert(nameOnlyUser.data().withdrawalsLocked === false, "User remains unlocked on name-only match");

      // Quarterly re-screen matches existing verified user via dobHash without raw DOB
      const qUid = "usr_e_sanc_quarterly";
      await seedBasicUser(qUid, {
        firstName: "Musa",
        lastName: "Sokoto",
        kycTier: 1,
        withdrawalsLocked: false,
      });
      await db.collection("private_kyc").doc(qUid).set({
        verifiedFirstName: "Musa",
        verifiedMiddleName: "Bello",
        verifiedLastName: "Sokoto",
        dobHash: computeKycIdHash("DOB", "1976-11-22", process.env.KYC_HASH_PEPPER),
      });

      const qRes = await sanctionsSvc.runQuarterlySanctionsRescreenCore();
      assert(qRes.exactMatches >= 1, "Quarterly re-screen matched via dobHash");
      const qUser = await db.collection("users").doc(qUid).get();
      assert(qUser.data().withdrawalsLocked === true, "Quarterly re-screen exact match auto-locked outgoing");
    })
  ) {
    passed++;
  }

  // Test 5: Weekly compliance digest grouping & adminCloseComplianceFlag RBAC + note enforcement
  total++;
  if (
    await runTest("5. weeklyComplianceReviewDigest groups open flags and adminCloseComplianceFlag requires compliance:manage + note", async () => {
      const capturedDigests = [];
      const monitor = getMonitoringService({
        sendDigestEmailFn: async (payload) => {
          capturedDigests.push(payload);
          return { sent: true };
        },
      });

      const digestRes = await monitor.weeklyComplianceReviewDigestCore();
      assert(digestRes.ok === true && digestRes.emailSent === true, "Digest generated & emailed");
      assert(digestRes.totalOpenFlags >= 5, `Expected >= 5 open flags, got ${digestRes.totalOpenFlags}`);
      assert(digestRes.dashboardUrl.includes("/admin?tab=Compliance"), "Digest links to Compliance tab");

      const typesFound = new Set(digestRes.groupedByType.map((g) => g.type));
      assert(typesFound.has("LINKED_ACCOUNTS"), "Digest grouped LINKED_ACCOUNTS");
      assert(typesFound.has("TAKEOVER_SIGNAL"), "Digest grouped TAKEOVER_SIGNAL");
      assert(typesFound.has("PASS_THROUGH"), "Digest grouped PASS_THROUGH");
      assert(typesFound.has("SANCTIONS_MATCH"), "Digest grouped SANCTIONS_MATCH");
      assert(typesFound.has("SANCTIONS_POSSIBLE_MATCH"), "Digest grouped SANCTIONS_POSSIBLE_MATCH");

      // Pick an open flag to close
      const listRes = await monitor.adminListComplianceFlagsCore({ statusFilter: "open" });
      assert(listRes.flags.length > 0, "Open flags returned in list");
      const targetFlagId = listRes.flags[0].flagId || listRes.flags[0].id;

      // Non-compliance:manage denied
      await assertRejectsCode(
        monitor.adminCloseComplianceFlagCore({
          adminUid: "adm_support",
          adminRole: "support_admin",
          flagId: targetFlagId,
          note: "Attempting close without manage permission",
        }),
        "permission-denied",
        "support_admin denied closing compliance flag",
      );

      // Blank note rejected
      await assertRejectsCode(
        monitor.adminCloseComplianceFlagCore({
          adminUid: "adm_super",
          adminRole: "super_admin",
          flagId: targetFlagId,
          note: " ",
        }),
        "invalid-argument",
        "Blank close note rejected",
      );

      // Valid super_admin close succeeds & writes audit log
      const closeRes = await monitor.adminCloseComplianceFlagCore({
        adminUid: "adm_super",
        adminRole: "super_admin",
        flagId: targetFlagId,
        note: "Verified source of funds & cleared false positive.",
      });
      assert(closeRes.status === "closed", "Flag closed");

      const closedDoc = await db.collection("compliance_flags").doc(targetFlagId).get();
      assert(closedDoc.data().status === "closed", "Flag status persisted as closed");

      const auditSnap = await db
        .collection("admin_audit_logs")
        .where("flagId", "==", targetFlagId)
        .limit(2)
        .get();
      assert(
        auditSnap.docs.some((d) => d.data().action === "COMPLIANCE_FLAG_CLOSED"),
        "COMPLIANCE_FLAG_CLOSED audit log recorded",
      );
    })
  ) {
    passed++;
  }

  console.log(`\nBatch E Summary: ${passed}/${total} tests passed.`);
  if (passed !== total) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal Batch E test failure:", err);
  process.exit(1);
});
