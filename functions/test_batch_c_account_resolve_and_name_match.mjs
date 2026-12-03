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

import { initializeApp } from "firebase/app";
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  setDoc,
} from "firebase/firestore";
import {
  getAuth,
  connectAuthEmulator,
  signInWithCustomToken,
  signOut,
} from "firebase/auth";
import { HttpsError } from "firebase-functions/v2/https";

import { confirmAccountDetailsCore, withdrawCore } from "./index.js";
import {
  computeAccountCacheId,
  createBankAccountService,
} from "./compliance/bankAccountService.js";

const clientApp = initializeApp(
  {
    apiKey: "fake-api-key-for-emulator",
    projectId: "vtu-site-43118",
  },
  "batch-c-client",
);
const clientDb = getFirestore(clientApp);
connectFirestoreEmulator(clientDb, "127.0.0.1", 8085);
const clientAuth = getAuth(clientApp);
connectAuthEmulator(clientAuth, "http://127.0.0.1:9099", { disableWarnings: true });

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

async function seedVerifiedUser(uid, { firstName, middleName = "", lastName, balance = 50000 }) {
  try {
    await admin.auth().createUser({ uid, email: `${uid}@test.paywaka.local`, emailVerified: true });
  } catch (e) {
    if (e?.code !== "auth/uid-already-exists") throw e;
  }

  await Promise.all([
    db.collection("users").doc(uid).set({
      uid,
      userEmail: `${uid}@test.paywaka.local`,
      firstName,
      lastName,
      userName: uid,
      kycTier: 1,
      kycStatus: "verified",
      accountReference: `PSA_${uid}`,
      accountNumber: "9001234567",
      walletBalance: balance,
      walletBalanceKobo: balance * 100,
      status: "Active",
      withdrawalsLocked: false,
    }),
    db.collection("private_kyc").doc(uid).set({
      tier1Verified: true,
      idType: "BVN",
      maskedLast4: "4321",
      verifiedFirstName: firstName,
      verifiedMiddleName: middleName,
      verifiedLastName: lastName,
    }),
  ]);
}

async function main() {
  console.log("\n=== PayWaka Batch C Emulator Tests ===\n");
  await db.collection("system_settings").doc("features").set(
    { walletEnabled: true, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true },
  );
  let passed = 0;
  let total = 0;

  // Test 1: confirmAccountDetailsCore rejects unauthenticated and invalid inputs
  total++;
  if (
    await runTest("1. confirmAccountDetailsCore enforces auth and 10-digit NUBAN validation", async () => {
      await assertRejectsCode(
        confirmAccountDetailsCore(null, { account_bank: "058", account_number: "0123456789" }),
        "unauthenticated",
        "Missing uid",
      );
      await assertRejectsCode(
        confirmAccountDetailsCore("user_c_val", { account_bank: "058", account_number: "12345" }),
        "invalid-argument",
        "Short NUBAN",
      );
      await assertRejectsCode(
        confirmAccountDetailsCore("user_c_val", { account_bank: "", account_number: "0123456789" }),
        "invalid-argument",
        "Missing bank code",
      );
    })
  ) {
    passed++;
  }

  // Test 2: confirmAccountDetailsCore caches in resolved_bank_accounts without raw NUBANs
  total++;
  if (
    await runTest("2. confirmAccountDetailsCore caches 15m and masks persisted account number", async () => {
      const uid = "user_c_cache";
      const bankCode = "058";
      const acctNum = "0192837465";
      const cacheId = computeAccountCacheId(bankCode, acctNum);
      await db.collection("resolved_bank_accounts").doc(cacheId).delete().catch(() => {});
      await db.collection("resolved_bank_accounts").doc(`rl_${uid}`).delete().catch(() => {});

      let fetchCalls = 0;
      const mockFetch = async () => {
        fetchCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "success",
            data: { account_number: acctNum, account_name: "CHUKWUEMEKA OKONKWO" },
          }),
        };
      };

      const res1 = await confirmAccountDetailsCore(
        uid,
        { account_bank: bankCode, account_number: acctNum },
        { fetchFn: mockFetch },
      );
      assert(res1.account_name === "CHUKWUEMEKA OKONKWO", "First call returns resolved name");
      assert(res1.account_number === acctNum, "Returns account number");
      assert(fetchCalls === 1, "First call invokes upstream API once");

      const res2 = await confirmAccountDetailsCore(
        uid,
        { account_bank: bankCode, account_number: acctNum },
        { fetchFn: mockFetch },
      );
      assert(res2.account_name === "CHUKWUEMEKA OKONKWO", "Second call returns cached name");
      assert(fetchCalls === 1, `Expected 1 upstream call due to cache hit, got ${fetchCalls}`);

      const cacheSnap = await db.collection("resolved_bank_accounts").doc(cacheId).get();
      assert(cacheSnap.exists, "Cache doc exists");
      const serialized = JSON.stringify(cacheSnap.data());
      assert(!serialized.includes(acctNum), "Raw account number must NOT appear in cache doc");
      assert(cacheSnap.data().maskedAccountNumber === "******7465", "Masked last 4 stored");
    })
  ) {
    passed++;
  }

  // Test 3: Per-UID rate limiting rejects bursts cleanly
  total++;
  if (
    await runTest("3. Bank resolve service enforces per-UID rate limit", async () => {
      const uid = "user_c_ratelimit";
      await db.collection("resolved_bank_accounts").doc(`rl_${uid}`).delete().catch(() => {});

      const service = createBankAccountService({
        db,
        admin,
        HttpsError,
        getFlwSecretKey: () => "mock",
        rateLimitMaxCalls: 2,
        rateLimitWindowMs: 60000,
        fetchFn: async (_url, opts) => {
          const parsed = JSON.parse(opts.body);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: "success",
              data: { account_number: parsed.account_number, account_name: "TEST USER" },
            }),
          };
        },
      });

      await service.resolveBankAccountCore({ uid, accountBank: "058", accountNumber: "1000000001" });
      await service.resolveBankAccountCore({ uid, accountBank: "058", accountNumber: "1000000002" });
      await assertRejectsCode(
        service.resolveBankAccountCore({ uid, accountBank: "058", accountNumber: "1000000003" }),
        "RATE_LIMIT_EXCEEDED",
        "3rd resolve within window rate limited",
      );
    })
  ) {
    passed++;
  }

  // Test 4: withdrawCore resolves name server-side & computes nameMatchesUser: true on match
  total++;
  if (
    await runTest("4. withdrawCore persists resolvedAccountName and nameMatchesUser: true on owner match", async () => {
      const uid = "user_c_wd_match";
      await seedVerifiedUser(uid, {
        firstName: "Adebayo",
        middleName: "Tunde",
        lastName: "Ogunleye",
        balance: 50000,
      });

      const targetAcct = "2233445566";
      await db.collection("resolved_bank_accounts").doc(computeAccountCacheId("058", targetAcct)).delete().catch(() => {});

      const mockFetch = async (url) => {
        if (url.includes("/balances")) {
          return { ok: true, json: async () => ({ status: "success", data: { available_balance: 50000 } }) };
        }
        if (url.includes("/accounts/resolve")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: "success",
              data: { account_number: targetAcct, account_name: "OGUNLEYE ADEBAYO TUNDE" },
            }),
          };
        }
        if (url.includes("/v3/transfers")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: "success",
              message: "Transfer Queued Successfully",
              data: { id: 991001, status: "NEW" },
            }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await withdrawCore(
        uid,
        {
          account_bank: "058",
          account_number: targetAcct,
          bankName: "GTBank",
          accountHolder: "Spoofed Client Name",
          amount: 2000,
          idempotencyKey: "wd-c-match-01",
          pin: "1234",
        },
        { skipPinCheck: true, fetchFn: mockFetch },
      );
      assert(res.status === "success", "Withdrawal queued");

      const [userTxSnap, upperTxSnap] = await Promise.all([
        db.collection("users").doc(uid).collection("Transactions").doc(res.reference).get(),
        db.collection("Transactions").doc(res.reference).get(),
      ]);
      assert(userTxSnap.exists && upperTxSnap.exists, "Both transaction docs exist");
      assert(userTxSnap.data().resolvedAccountName === "OGUNLEYE ADEBAYO TUNDE", "User tx saved server resolvedAccountName");
      assert(userTxSnap.data().nameMatchesUser === true, "User tx saved nameMatchesUser: true");
      assert(upperTxSnap.data().resolvedAccountName === "OGUNLEYE ADEBAYO TUNDE", "Global tx saved resolvedAccountName");
      assert(upperTxSnap.data().nameMatchesUser === true, "Global tx saved nameMatchesUser: true");
    })
  ) {
    passed++;
  }

  // Test 5: withdrawCore is non-blocking on name mismatch & transient resolve failure
  total++;
  if (
    await runTest("5. withdrawCore is non-blocking on name mismatch (false) and transient resolve error (null)", async () => {
      const uid = "user_c_wd_mismatch";
      await seedVerifiedUser(uid, {
        firstName: "Adebayo",
        lastName: "Ogunleye",
        balance: 50000,
      });

      const mismatchAcct = "3344556677";
      const failAcct = "4455667788";
      await Promise.all([
        db.collection("resolved_bank_accounts").doc(computeAccountCacheId("044", mismatchAcct)).delete().catch(() => {}),
        db.collection("resolved_bank_accounts").doc(computeAccountCacheId("044", failAcct)).delete().catch(() => {}),
      ]);

      const mockFetch = async (url, opts) => {
        if (url.includes("/balances")) {
          return { ok: true, json: async () => ({ status: "success", data: { available_balance: 50000 } }) };
        }
        if (url.includes("/accounts/resolve")) {
          const body = JSON.parse(opts.body);
          if (body.account_number === mismatchAcct) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                status: "success",
                data: { account_number: mismatchAcct, account_name: "CHINEDU EZE" },
              }),
            };
          }
          return {
            ok: false,
            status: 503,
            json: async () => ({ status: "error", message: "Upstream temporarily down" }),
          };
        }
        if (url.includes("/v3/transfers")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: "success",
              message: "Transfer Queued Successfully",
              data: { id: 991002, status: "NEW" },
            }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const resMismatch = await withdrawCore(
        uid,
        {
          account_bank: "044",
          account_number: mismatchAcct,
          bankName: "Access Bank",
          accountHolder: "CHINEDU EZE",
          amount: 1000,
          idempotencyKey: "wd-c-mismatch-01",
          pin: "1234",
        },
        { skipPinCheck: true, fetchFn: mockFetch },
      );
      assert(resMismatch.status === "success", "Mismatch withdrawal must NOT be blocked");
      const mismatchTx = await db.collection("users").doc(uid).collection("Transactions").doc(resMismatch.reference).get();
      assert(mismatchTx.data().resolvedAccountName === "CHINEDU EZE", "Mismatch tx saved resolved name");
      assert(mismatchTx.data().nameMatchesUser === false, "Mismatch tx saved nameMatchesUser: false");

      const resFail = await withdrawCore(
        uid,
        {
          account_bank: "044",
          account_number: failAcct,
          bankName: "Access Bank",
          accountHolder: "Client Provided Name",
          amount: 1000,
          idempotencyKey: "wd-c-failresolve-01",
          pin: "1234",
        },
        { skipPinCheck: true, fetchFn: mockFetch },
      );
      assert(resFail.status === "success", "Transient resolve failure must NOT block withdrawal");
      const failTx = await db.collection("users").doc(uid).collection("Transactions").doc(resFail.reference).get();
      assert(failTx.data().resolvedAccountName === null, "Transient failure leaves resolvedAccountName: null");
      assert(failTx.data().nameMatchesUser === null, "Transient failure leaves nameMatchesUser: null");
    })
  ) {
    passed++;
  }

  // Test 6: Firestore client rules support useAccountLimits reads while denying resolved_bank_accounts
  total++;
  if (
    await runTest("6. Client SDK can read own daily_totals & system_settings/kyc_tiers, denied on resolved_bank_accounts", async () => {
      const uid = "user_c_wd_match";
      const token = await admin.auth().createCustomToken(uid);
      await signInWithCustomToken(clientAuth, token);

      await db.collection("system_settings").doc("kyc_tiers").set({
        kycEnabled: true,
        merchantPayoutCapNaira: 5000000,
      }, { merge: true });

      const todayKey = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      const dailySnap = await getDoc(doc(clientDb, "users", uid, "daily_totals", todayKey));
      assert(dailySnap.exists(), "Owner can read own daily_totals doc for Limits UI");
      assert(dailySnap.data().outflowNaira >= 2000, "daily_totals reflects withdrawal outflow");

      const settingsSnap = await getDoc(doc(clientDb, "system_settings", "kyc_tiers"));
      assert(settingsSnap.exists(), "Authenticated client can read system_settings/kyc_tiers");

      let cacheBlocked = false;
      try {
        await getDoc(doc(clientDb, "resolved_bank_accounts", `rl_${uid}`));
      } catch {
        cacheBlocked = true;
      }
      assert(cacheBlocked, "Client SDK read on resolved_bank_accounts must be denied");

      let cacheWriteBlocked = false;
      try {
        await setDoc(doc(clientDb, "resolved_bank_accounts", "spoofed"), { accountName: "Hacked" });
      } catch {
        cacheWriteBlocked = true;
      }
      assert(cacheWriteBlocked, "Client SDK write on resolved_bank_accounts must be denied");

      await signOut(clientAuth);
    })
  ) {
    passed++;
  }

  console.log(`\nBatch C Summary: ${passed}/${total} tests passed.`);
  if (passed !== total) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal Batch C test failure:", err);
  process.exit(1);
});
