process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8085";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.GCLOUD_PROJECT = "vtu-site-43118";
process.env.FUNCTIONS_EMULATOR = "true";
process.env.PIN_PEPPER_SECRET_V1 = "dev_pepper_secret_v1_mock_value_for_testing_123456";
process.env.FLW_MSECRET_KEY = "FLWSECK_TEST-mock-secret-key";
process.env.FLW_WEBHOOK_HASH = "mock-webhook-hash";

import admin from "firebase-admin";

if (!admin.apps.length) {
  admin.initializeApp({ projectId: "vtu-site-43118" });
}
const db = admin.firestore();

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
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

async function main() {
  console.log("==================================================================");
  console.log("BATCH A VERIFICATION: WEBHOOK IDEMPOTENCY, REFUNDS & LEGACY RETIREMENT");
  console.log("==================================================================\n");

  await db.collection("system_settings").doc("features").set(
    { walletEnabled: true, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true },
  );

  const indexModule = await import("./index.js");
  const webhookMod = await import("./compliance/webhookAndRefundService.js");

  const {
    reverseFailedWithdrawalOnce,
    handleFlutterwaveWebhookCore,
    paymentRedirect,
    verifyTransactionStatus,
    payoutBill,
    toKobo,
  } = indexModule;
  const { extractDepositFeeMetadata } = webhookMod;

  let allPassed = true;
  const cleanupRefs = [];

  // -------------------------------------------------------------------------
  // Test 1: Concurrent 400 rejection + FAILED webhook + verify poll refunds ONCE
  // -------------------------------------------------------------------------
  const p1 = await runTest(
    "1. Concurrent 400 + transfer.completed (FAILED) webhook + verify poll refunds exactly once",
    async () => {
      const uid = `usr_batch_a_wd_${Date.now()}`;
      const wdRef = `pwkwd_batcha_${Date.now()}`;
      const feeRef = `pwkfe_batcha_${Date.now()}`;

      // Starting balance: ₦10,000, debited ₦5,010 (₦5,000 principal + ₦10 fee) -> ₦4,990 remaining
      await db.collection("users").doc(uid).set({
        uid,
        userEmail: `${uid}@paywaka.test`,
        firstName: "Ada",
        lastName: "Okafor",
        walletBalance: 4990,
        walletBalanceKobo: 499000,
        accountReference: `PSA_${uid}`,
      });
      await db.collection("users").doc(uid).collection("Transactions").doc(wdRef).set({
        tx_ref: wdRef,
        reference: wdRef,
        feeRef,
        userId: uid,
        uid,
        amount: 5000,
        amountKobo: 500000,
        fee: 10,
        feeKobo: 1000,
        totalDebit: 5010,
        totalDebitKobo: 501000,
        status: "PENDING",
        refunded: false,
      });
      await db.collection("users").doc(uid).collection("Transactions").doc(feeRef).set({
        tx_ref: feeRef,
        reference: feeRef,
        parentTxRef: wdRef,
        userId: uid,
        uid,
        amount: 10,
        amountKobo: 1000,
        status: "PENDING",
      });
      await db.collection("transfer_references").doc(wdRef).set({
        reference: wdRef,
        uid,
        feeRef,
        type: "WITHDRAWAL",
        amountKobo: 500000,
        feeKobo: 1000,
        totalDebitKobo: 501000,
        status: "PENDING",
      });

      const failedWebhookPayload = {
        event: "transfer.completed",
        data: {
          id: 99001122,
          reference: wdRef,
          amount: 5000,
          currency: "NGN",
          status: "FAILED",
          complete_message: "Account tier limit exceeded",
          bank_name: "Access Bank",
          account_number: "0123456789",
        },
      };

      const [syncRes, webhookRes, pollRes] = await Promise.all([
        reverseFailedWithdrawalOnce({
          uid,
          reference: wdRef,
          failureReason: "Transfer limit exceeded (400)",
          completeMessage: "Account tier limit exceeded",
          source: "withdraw_sync_rejection",
          skipNotify: true,
        }),
        handleFlutterwaveWebhookCore(failedWebhookPayload, { skipNotify: true }),
        reverseFailedWithdrawalOnce({
          uid,
          reference: wdRef,
          failureReason: "Declined on poll",
          completeMessage: "Account tier limit exceeded",
          source: "verify_withdrawal_status",
          skipNotify: true,
        }),
      ]);

      const refundCount = [
        syncRes?.refundedNow,
        webhookRes?.result?.refundedNow,
        pollRes?.refundedNow,
      ].filter(Boolean).length;

      assert(refundCount === 1, `Expected exactly 1 refund execution, got ${refundCount}`);

      const userSnap = await db.collection("users").doc(uid).get();
      assert(userSnap.data().walletBalance === 10000, `Expected ₦10,000 balance, got ${userSnap.data().walletBalance}`);
      assert(userSnap.data().walletBalanceKobo === 1000000, `Expected 1,000,000 kobo, got ${userSnap.data().walletBalanceKobo}`);

      const txSnap = await db.collection("users").doc(uid).collection("Transactions").doc(wdRef).get();
      const tx = txSnap.data();
      assert(tx.status === "FAILED", `Expected FAILED status, got ${tx.status}`);
      assert(tx.refunded === true, "Expected refunded === true");
      assert(tx.complete_message === "Account tier limit exceeded", `Expected complete_message preserved, got ${tx.complete_message}`);

      const feeSnap = await db.collection("users").doc(uid).collection("Transactions").doc(feeRef).get();
      assert(feeSnap.data().status === "FAILED", `Expected feeRef status FAILED, got ${feeSnap.data().status}`);

      cleanupRefs.push(
        db.collection("users").doc(uid).collection("Transactions").doc(wdRef),
        db.collection("users").doc(uid).collection("Transactions").doc(feeRef),
        db.collection("users").doc(uid),
        db.collection("transfer_references").doc(wdRef),
        db.collection("Transactions").doc(wdRef),
        db.collection("transactions").doc(wdRef),
        db.collection("Transactions").doc(feeRef),
        db.collection("transactions").doc(feeRef),
        db.collection("processed_webhooks").doc(`flw_transfer.completed_99001122`),
      );
    },
  );
  if (!p1) allPassed = false;

  // -------------------------------------------------------------------------
  // Test 2: Duplicate PayoutSubaccountWalletFunding webhook credits ONCE
  // -------------------------------------------------------------------------
  const p2 = await runTest(
    "2. Concurrent + replayed PayoutSubaccountWalletFunding webhook (barter_id lookup) credits once",
    async () => {
      const uid = `usr_batch_a_psa_${Date.now()}`;
      const barterId = `4985${String(Date.now()).slice(-4)}`;
      const acctRef = `PSA_REF_${Date.now()}`;
      const flwTxId = Number(`77${String(Date.now()).slice(-6)}`);

      await db.collection("users").doc(uid).set({
        uid,
        userEmail: `${uid}@paywaka.test`,
        firstName: "Chidi",
        lastName: "Nwosu",
        walletBalance: 1000,
        walletBalanceKobo: 100000,
        accountReference: acctRef,
        barter_id: barterId,
        accountNumber: "9012345678",
        bankName: "Wema Bank PLC",
      });

      const psaPayload = {
        "event.type": "PayoutSubaccountWalletFunding",
        data: {
          id: flwTxId,
          account_number: barterId,
          bank_code: "flutterwave",
          full_name: "PAYOUTSUB Chidi Nwosu",
          created_at: new Date().toISOString(),
          currency: "NGN",
          amount: 15000,
          status: "SUCCESSFUL",
          reference: `flw_ref_${Date.now()}`,
          meta: {
            AccountId: 2637748,
            sender_name: "Tunde Bakare",
            sender_account_number: "0192837465",
          },
        },
      };

      const [r1, r2] = await Promise.all([
        handleFlutterwaveWebhookCore(psaPayload, { skipNotify: true }),
        handleFlutterwaveWebhookCore(psaPayload, { skipNotify: true }),
      ]);
      const r3 = await handleFlutterwaveWebhookCore(psaPayload, { skipNotify: true });

      const creditedRuns = [r1, r2, r3].filter((r) => r?.result?.credited === true).length;
      assert(creditedRuns === 1, `Expected exactly 1 credit, got ${creditedRuns}`);

      const uSnap = await db.collection("users").doc(uid).get();
      assert(uSnap.data().walletBalance === 16000, `Expected ₦16,000, got ${uSnap.data().walletBalance}`);
      assert(uSnap.data().walletBalanceKobo === 1600000, `Expected 1,600,000 kobo, got ${uSnap.data().walletBalanceKobo}`);

      cleanupRefs.push(
        db.collection("users").doc(uid),
        db.collection("processed_webhooks").doc(`flw_payoutsubaccountwalletfunding_${flwTxId}`),
        db.collection("deposit_sessions").doc(psaPayload.data.reference),
      );
    },
  );
  if (!p2) allPassed = false;

  // -------------------------------------------------------------------------
  // Test 3: Deposit webhook credits FULL verified amount & stores fee metadata
  // -------------------------------------------------------------------------
  const p3 = await runTest(
    "3. Verified deposit credits FULL amount (no deduction) & stores gatewayFee + expectedPlatformCost metadata",
    async () => {
      const uid = `usr_batch_a_meta_${Date.now()}`;
      const acctNum = `8099${String(Date.now()).slice(-6)}`;
      const flwTxId = Number(`88${String(Date.now()).slice(-6)}`);
      const depositRef = `PSA_DEP_${Date.now()}`;

      await db.collection("users").doc(uid).set({
        uid,
        userEmail: `${uid}@paywaka.test`,
        firstName: "Zainab",
        lastName: "Bello",
        walletBalance: 0,
        walletBalanceKobo: 0,
        accountReference: `PSA_${uid}`,
        accountNumber: acctNum,
      });

      const mockFetch = async (url) => {
        if (String(url).includes(`/v3/transactions/${flwTxId}/verify`)) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: "success",
              data: {
                id: flwTxId,
                status: "SUCCESSFUL",
                currency: "NGN",
                amount: 25000,
                app_fee: 350,
                stamp_duty: 50,
              },
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({ status: "error" }) };
      };

      const res = await handleFlutterwaveWebhookCore(
        {
          event: "charge.completed",
          data: {
            id: flwTxId,
            account_number: acctNum,
            amount: 25000,
            currency: "NGN",
            status: "SUCCESSFUL",
            reference: depositRef,
          },
        },
        { fetchFn: mockFetch, skipNotify: true },
      );

      assert(res?.result?.credited === true, "Expected deposit to be credited");
      assert(res?.result?.amount === 25000, `Expected full ₦25,000 credited, got ${res?.result?.amount}`);

      const uSnap = await db.collection("users").doc(uid).get();
      assert(uSnap.data().walletBalance === 25000, `Expected full ₦25,000 in wallet, got ${uSnap.data().walletBalance}`);

      const txRef = res.result.tx_ref;
      const txSnap = await db.collection("users").doc(uid).collection("Transactions").doc(txRef).get();
      const tx = txSnap.data();
      assert(tx.amount === 25000, `Expected tx.amount === 25000, got ${tx.amount}`);
      assert(tx.gatewayFee === 350, `Expected gatewayFee === 350, got ${tx.gatewayFee}`);
      assert(tx.stampDuty === 50, `Expected stampDuty === 50, got ${tx.stampDuty}`);
      assert(tx.expectedStampDuty === 50, `Expected expectedStampDuty === 50, got ${tx.expectedStampDuty}`);
      assert(tx.expectedPlatformCost === 400, `Expected expectedPlatformCost === 400, got ${tx.expectedPlatformCost}`);

      // Verify metadata formula boundaries (₦500k cap + ₦5k below stamp duty threshold)
      const highCap = extractDepositFeeMetadata({ creditedAmount: 500000 });
      assert(highCap.expectedPlatformCost === 2050, `Expected 2050 cap+stamp, got ${highCap.expectedPlatformCost}`);
      const belowStamp = extractDepositFeeMetadata({ creditedAmount: 5000 });
      assert(belowStamp.expectedStampDuty === 0, "Expected 0 stamp duty below ₦10,000");
      assert(belowStamp.expectedPlatformCost === 70, `Expected 70 platform cost for ₦5,000, got ${belowStamp.expectedPlatformCost}`);

      cleanupRefs.push(
        db.collection("users").doc(uid).collection("Transactions").doc(txRef),
        db.collection("users").doc(uid),
        db.collection("processed_webhooks").doc(`flw_charge.completed_${flwTxId}`),
        db.collection("deposit_sessions").doc(depositRef.replace(/^PSA_/i, "")),
        db.collection("transfer_references").doc(txRef),
        db.collection("Transactions").doc(txRef),
        db.collection("transactions").doc(txRef),
      );
    },
  );
  if (!p3) allPassed = false;

  // -------------------------------------------------------------------------
  // Test 4: Legacy transfer.completed + PSA path preserved
  // -------------------------------------------------------------------------
  const p4 = await runTest(
    "4. Legacy transfer.completed (debit_currency=PSA, narration=WALLET FUNDING) still credits full amount",
    async () => {
      const uid = `usr_batch_a_legacy_${Date.now()}`;
      const acctNum = `7088${String(Date.now()).slice(-6)}`;
      const flwTxId = Number(`66${String(Date.now()).slice(-6)}`);
      const legacyRef = `PSA_LEG_${Date.now()}`;

      await db.collection("users").doc(uid).set({
        uid,
        userEmail: `${uid}@paywaka.test`,
        firstName: "Kemi",
        lastName: "Adeyemi",
        walletBalance: 0,
        walletBalanceKobo: 0,
        accountReference: `PSA_${uid}`,
        accountNumber: acctNum,
      });

      const res = await handleFlutterwaveWebhookCore(
        {
          event: "transfer.completed",
          data: {
            id: flwTxId,
            account_number: acctNum,
            debit_currency: "PSA",
            narration: "WALLET FUNDING",
            amount: 12000,
            currency: "NGN",
            status: "SUCCESSFUL",
            reference: legacyRef,
          },
        },
        { skipNotify: true },
      );

      assert(res?.result?.credited === true, "Expected legacy PSA transfer to credit");
      const uSnap = await db.collection("users").doc(uid).get();
      assert(uSnap.data().walletBalance === 12000, `Expected ₦12,000, got ${uSnap.data().walletBalance}`);

      const txRef = res.result.tx_ref;
      cleanupRefs.push(
        db.collection("users").doc(uid).collection("Transactions").doc(txRef),
        db.collection("users").doc(uid),
        db.collection("processed_webhooks").doc(`flw_transfer.completed_${flwTxId}`),
        db.collection("deposit_sessions").doc(legacyRef.replace(/^PSA_/i, "")),
        db.collection("transfer_references").doc(txRef),
        db.collection("Transactions").doc(txRef),
        db.collection("transactions").doc(txRef),
      );
    },
  );
  if (!p4) allPassed = false;

  // -------------------------------------------------------------------------
  // Test 5: webhook_debug records 30-day TTL & strictly redacts PII
  // -------------------------------------------------------------------------
  const p5 = await runTest(
    "5. webhook_debug stores 30-day TTL and strictly redacts BVN, NIN, DOB, full names, and account numbers",
    async () => {
      const secretAccount = "0987654321";
      const secretBvn = "22233344455";
      const secretNin = "99887766554";
      const secretName = "Secret Fullname";
      const secretDob = "1994-05-12";

      await handleFlutterwaveWebhookCore(
        {
          "event.type": "PayoutSubaccountWalletFunding",
          data: {
            id: 55112233,
            account_number: secretAccount,
            full_name: secretName,
            bvn: secretBvn,
            nin: secretNin,
            dateOfBirth: secretDob,
            status: "SUCCESSFUL",
            amount: 5000,
            meta: {
              sender_name: "Private Sender",
              sender_account_number: "1122334455",
            },
          },
        },
        { skipNotify: true },
      );

      const debugSnap = await db
        .collection("webhook_debug")
        .orderBy("createdAt", "desc")
        .limit(1)
        .get();
      assert(!debugSnap.empty, "Expected at least one webhook_debug document");

      const docData = debugSnap.docs[0].data();
      const serialized = JSON.stringify(docData);
      assert(!serialized.includes(secretAccount), "Raw account number leaked in webhook_debug!");
      assert(!serialized.includes("1122334455"), "Raw sender account number leaked in webhook_debug!");
      assert(!serialized.includes(secretBvn), "Raw BVN leaked in webhook_debug!");
      assert(!serialized.includes(secretNin), "Raw NIN leaked in webhook_debug!");
      assert(!serialized.includes(secretName), "Full name leaked in webhook_debug!");
      assert(!serialized.includes("Private Sender"), "Sender name leaked in webhook_debug!");
      assert(!serialized.includes(secretDob), "DOB leaked in webhook_debug!");
      assert(docData.expiresAt && typeof docData.expiresAt.toDate === "function", "Expected expiresAt Timestamp TTL");

      const ttlDays = (docData.expiresAt.toDate().getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      assert(ttlDays > 28 && ttlDays <= 31, `Expected ~30-day TTL, got ${ttlDays.toFixed(2)} days`);

      const allDebug = await db.collection("webhook_debug").get();
      allDebug.docs.forEach((d) => cleanupRefs.push(d.ref));
    },
  );
  if (!p5) allPassed = false;

  // -------------------------------------------------------------------------
  // Test 6: Legacy unguarded callables are retired with failed-precondition
  // -------------------------------------------------------------------------
  const p6 = await runTest(
    "6. Legacy unguarded callables (paymentRedirect, verifyTransactionStatus, payoutBill) are disabled",
    async () => {
      for (const [label, fn] of [
        ["paymentRedirect", paymentRedirect],
        ["verifyTransactionStatus", verifyTransactionStatus],
        ["payoutBill", payoutBill],
      ]) {
        let code = null;
        try {
          await fn.run({ auth: { uid: "any_uid" }, data: {} });
        } catch (err) {
          code = err?.code || err?.message;
        }
        assert(
          String(code).includes("failed-precondition"),
          `Expected ${label} to reject with failed-precondition, got ${code}`,
        );
      }
    },
  );
  if (!p6) allPassed = false;

  // Cleanup test docs
  await Promise.allSettled(cleanupRefs.map((ref) => ref.delete()));

  console.log("\n==================================================================");
  if (allPassed) {
    console.log("🎉 ALL BATCH A TESTS PASSED!");
    process.exit(0);
  } else {
    console.error("❌ ONE OR MORE BATCH A TESTS FAILED!");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal Batch A test error:", err);
  process.exit(1);
});
