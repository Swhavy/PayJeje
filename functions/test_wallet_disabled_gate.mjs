import assert from "node:assert/strict";
import {
  createFeatureFlagsService,
  parseWalletEnabledDoc,
  WALLET_NOT_LIVE_CODE,
} from "./compliance/featureFlags.js";
import { createKycService } from "./compliance/kycService.js";
import { createKycUpgradeService } from "./compliance/kycUpgradeService.js";
import { createCashbackService } from "./cashbackService.js";

class MockHttpsError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function createMockDb(initialDocs = {}) {
  const store = new Map(Object.entries(initialDocs));

  const makeDocRef = (path) => ({
    path,
    async get() {
      if (!store.has(path)) {
        return { exists: false, data: () => undefined };
      }
      const value = store.get(path);
      return { exists: true, data: () => value };
    },
    async set(data, opts = {}) {
      if (opts?.merge && store.has(path)) {
        store.set(path, { ...store.get(path), ...data });
      } else {
        store.set(path, data);
      }
    },
  });

  return {
    store,
    collection(colName) {
      return {
        doc(docId) {
          return makeDocRef(`${colName}/${docId}`);
        },
      };
    },
  };
}

// 1. parseWalletEnabledDoc strict boolean parsing
assert.equal(parseWalletEnabledDoc(undefined), false);
assert.equal(parseWalletEnabledDoc(null), false);
assert.equal(parseWalletEnabledDoc({}), false);
assert.equal(parseWalletEnabledDoc({ walletEnabled: false }), false);
assert.equal(parseWalletEnabledDoc({ walletEnabled: "true" }), false);
assert.equal(parseWalletEnabledDoc({ walletEnabled: 1 }), false);
assert.equal(parseWalletEnabledDoc({ walletEnabled: true }), true);

// 2. Missing system_settings/features defaults strictly to false & throws WALLET_NOT_LIVE
{
  const db = createMockDb({});
  const flags = createFeatureFlagsService({ db, HttpsError: MockHttpsError, cacheTtlMs: 0 });
  assert.equal(await flags.isWalletEnabled(), false);

  await assert.rejects(
    () => flags.assertWalletEnabled("withdraw"),
    (err) =>
      err instanceof MockHttpsError &&
      err.code === "failed-precondition" &&
      err.details?.code === WALLET_NOT_LIVE_CODE,
  );
}

// 3. Explicit walletEnabled = false blocks KYC, KYC upgrades, and cashback/bill actions
{
  const db = createMockDb({
    "system_settings/features": { walletEnabled: false },
  });
  const flags = createFeatureFlagsService({ db, HttpsError: MockHttpsError, cacheTtlMs: 0 });
  assert.equal(await flags.isWalletEnabled(), false);

  const kycService = createKycService({
    db,
    admin: { firestore: { FieldValue: { serverTimestamp: () => "NOW" } } },
    HttpsError: MockHttpsError,
    kycProvider: {},
    getKycPepper: () => "test_pepper",
    createWalletFn: async () => {
      throw new Error("MUST NOT CALL createWalletFn WHEN WALLET DISABLED");
    },
    createVirtualAccountFn: async () => {
      throw new Error("MUST NOT CALL createVirtualAccountFn WHEN WALLET DISABLED");
    },
    featureFlagsService: flags,
  });

  await assert.rejects(
    () =>
      kycService.initiateTier1KycCore({
        authContext: { uid: "u1", token: { email_verified: true } },
        data: {},
      }),
    (err) => err?.details?.code === WALLET_NOT_LIVE_CODE,
  );

  await assert.rejects(
    () =>
      kycService.completeTier1KycCore({
        uid: "u1",
        reference: "ref_1",
      }),
    (err) => err?.details?.code === WALLET_NOT_LIVE_CODE,
  );

  const webhookRes = await kycService.handleBvnCompletedWebhook({
    data: { reference: "ref_1" },
  });
  assert.equal(webhookRes.ignored, true);
  assert.equal(webhookRes.body, "wallet_not_live_ignored");

  const upgradeService = createKycUpgradeService({
    db,
    admin: { firestore: { FieldValue: { serverTimestamp: () => "NOW" } } },
    HttpsError: MockHttpsError,
    getKycPepper: () => "test_pepper",
    hasAdminPermission: () => true,
    featureFlagsService: flags,
  });

  await assert.rejects(
    () =>
      upgradeService.submitKycUpgradeRequestCore({
        uid: "u1",
        payload: { targetTier: 2 },
      }),
    (err) => err?.details?.code === WALLET_NOT_LIVE_CODE,
  );

  const cashbackService = createCashbackService({
    db,
    stripUndefined: (x) => x,
    writeUpperLevelTransaction: async () => {},
    generatePaywakaRef: () => "pwk_test",
    settleUserPsaToMerchantCore: async () => {},
    recordPendingSettlement: async () => {},
    cancelPendingSettlement: async () => {},
    awardTransactionPointsCore: async () => {},
    verifyUserPinCore: async () => true,
    verifyClubKonnectOrderStatus: async () => ({}),
    getFlutterwaveMerchantId: () => "100381242",
    FLW_SECRET_KEY: { value: () => "test" },
    assertWholeNairaKobo: () => {},
    getPricingConfigCore: async () => ({}),
    calculatePlanPricing: () => ({}),
    featureFlagsService: flags,
  });

  await assert.rejects(
    () =>
      cashbackService.reservePurchaseFundsCore({
        uid: "u1",
        requestId: "req_1",
        category: "Airtime",
        provider: "MTN",
        faceAmountNaira: 100,
        config: {},
      }),
    (err) => err?.details?.code === WALLET_NOT_LIVE_CODE,
  );

  await assert.rejects(
    () =>
      cashbackService.transferCashbackToWalletCore({
        uid: "u1",
        requestedAmountNaira: 1000,
        pin: "1234",
      }),
    (err) => err?.details?.code === WALLET_NOT_LIVE_CODE,
  );
}

// 4. Explicit walletEnabled = true flips flag live
{
  const db = createMockDb({
    "system_settings/features": { walletEnabled: true },
  });
  const flags = createFeatureFlagsService({ db, HttpsError: MockHttpsError, cacheTtlMs: 0 });
  assert.equal(await flags.isWalletEnabled(), true);
  assert.equal(await flags.assertWalletEnabled("withdraw"), true);
}

console.log("PASS: test_wallet_disabled_gate.mjs");
