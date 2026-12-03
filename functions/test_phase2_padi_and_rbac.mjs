import assert from "node:assert/strict";
import { executeDisputeAction } from "./disputes/actions.js";
import { createPadiDisputeService } from "./disputes/disputeService.js";
import {
  getClarificationChips,
  getPublicFaqDropdownItems,
  getStaticFaqReply,
} from "./disputes/publicKnowledgeBase.js";

function createMockDb(initialDocs = {}) {
  const store = new Map(Object.entries(initialDocs));
  let autoId = 1;

  const makeDocRef = (path) => ({
    id: path.split("/").pop(),
    path,
    async get() {
      if (!store.has(path)) {
        return { exists: false, data: () => undefined };
      }
      const value = store.get(path);
      return { exists: true, id: path.split("/").pop(), data: () => value };
    },
    async set(data, opts = {}) {
      if (opts?.merge && store.has(path)) {
        store.set(path, { ...store.get(path), ...data });
      } else {
        store.set(path, data);
      }
    },
  });

  const makeCollectionRef = (colPath) => ({
    doc(docId = `auto_${autoId++}`) {
      return makeDocRef(`${colPath}/${docId}`);
    },
    async add(data) {
      const id = `auto_${autoId++}`;
      const ref = makeDocRef(`${colPath}/${id}`);
      await ref.set(data);
      return ref;
    },
  });

  return {
    store,
    collection(colName) {
      return makeCollectionRef(colName);
    },
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, opts) => ref.set(data, opts),
      };
      return await fn(tx);
    },
  };
}

// 1. executeDisputeAction blocks wallet financial actions when walletEnabled === false
{
  const db = createMockDb();
  let refundCalled = false;
  for (const action of ["refund_bill", "refund_duplicate_bill", "reverse_withdrawal"]) {
    const res = await executeDisputeAction({
      db,
      decision: { action, targetTxnId: "txn_123" },
      uid: "user_1",
      disputeId: "disp_1",
      txn: { id: "txn_123", amount: 1500 },
      refundPurchaseFundsCore: async () => {
        refundCalled = true;
      },
      walletEnabled: false,
    });
    assert.equal(res.executed, false);
    assert.equal(res.action, action);
    assert.equal(res.blockedByWalletDisabled, true);
    assert.equal(res.reason, "WALLET_NOT_LIVE");
  }
  assert.equal(refundCalled, false);

  // Account security freeze must remain operational even while wallets are coming soon
  const freezeRes = await executeDisputeAction({
    db,
    decision: { action: "freeze_account", escalateReason: "reported_compromise" },
    uid: "user_1",
    disputeId: "disp_2",
    walletEnabled: false,
  });
  assert.equal(freezeRes.executed, true);
  assert.equal(freezeRes.action, "freeze_account");
  assert.equal(db.store.get("users/user_1")?.withdrawalsLocked, true);
}

// 2. Public KB returns wallet-coming-soon copy and non-wallet chips when walletEnabled === false
{
  const walletFaq = getStaticFaqReply("wallet_funding", { walletEnabled: false });
  assert.match(walletFaq, /coming soon/i);

  const dropdownItems = getPublicFaqDropdownItems("about_paywaka", { walletEnabled: false });
  const aboutItem = dropdownItems.find((item) => item.id === "about_paywaka");
  assert.ok(aboutItem);
  assert.match(aboutItem.answer, /coming soon/i);
  assert.match(aboutItem.answer, /Meal Vouchers/i);

  const chips = getClarificationChips(false);
  assert.deepEqual(
    chips.map((c) => c.id),
    ["voucher_rejected", "voucher_not_honoured", "account_security"],
  );
}

// 3. createPadiDisputeService respects featureFlagsService.isWalletEnabled() === false
{
  const db = createMockDb();
  let clubkonnectCalled = false;
  let fetchCalled = false;

  const padi = createPadiDisputeService({
    db,
    FLW_SECRET_KEY: { value: () => "flw-test" },
    verifyClubKonnectOrderStatus: async () => {
      clubkonnectCalled = true;
      return {};
    },
    refundPurchaseFundsCore: async () => {},
    notifyUserSafe: async () => {},
    getResendClient: () => null,
    getResendFromAddress: () => "no-reply@paywakaapp.com",
    getPaywakaLogoAttachment: () => null,
    verifyAdmin: async () => {},
    featureFlagsService: {
      isWalletEnabled: async () => false,
    },
    fetchFn: async () => {
      fetchCalled = true;
      throw new Error("Should not call external network while walletEnabled=false");
    },
  });

  const vtuRes = await padi.openDisputeCore({
    uid: "user_2",
    data: { source: "button", category: "vtu_not_delivered", userNote: "Airtime missing" },
  });
  assert.equal(vtuRes.ok, true);
  assert.equal(vtuRes.mode, "chat");
  assert.equal(vtuRes.status, "info");
  assert.equal(vtuRes.walletNotLive, true);
  assert.match(vtuRes.message, /coming soon/i);

  const depRes = await padi.openDisputeCore({
    uid: "user_2",
    data: {
      source: "button",
      category: "deposit_not_credited",
      paymentRef: "FLW_REF_999",
    },
  });
  assert.equal(depRes.ok, true);
  assert.equal(depRes.walletNotLive, true);
  assert.equal(clubkonnectCalled, false);
  assert.equal(fetchCalled, false);

  const helloRes = await padi.padiChatCore({
    uid: "user_2",
    data: { message: "hello" },
  });
  assert.equal(helloRes.ok, true);
  assert.equal(helloRes.mode, "chat");
  assert.equal(helloRes.intent, "greeting_smalltalk");
  assert.match(helloRes.message, /coming soon/i);
  assert.ok(Array.isArray(helloRes.quickChips));
  assert.ok(helloRes.quickChips.every((c) => !c.id.includes("vtu") && !c.id.includes("deposit")));

  const faqRes = await padi.padiChatCore({
    uid: "user_2",
    data: { message: "How do I fund my wallet?" },
  });
  assert.equal(faqRes.ok, true);
  assert.equal(faqRes.intent, "product_faq");
  assert.equal(faqRes.faqTopic, "wallet_funding");
  assert.match(faqRes.message, /coming soon/i);
}

console.log("test_phase2_padi_and_rbac.mjs: PASS");
