import assert from "node:assert/strict";
import {
  acquireWalletProvisioningLock,
  releaseWalletProvisioningLock,
  assertValidClientIdempotencyKey,
} from "./compliance/idempotencyAndLocks.js";
import { executeDisputeAction } from "./disputes/actions.js";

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
    async delete() {
      store.delete(path);
    },
  });

  return {
    store,
    collection(colName) {
      return {
        doc(docId = `auto_${autoId++}`) {
          return makeDocRef(`${colName}/${docId}`);
        },
        async add(data) {
          const ref = makeDocRef(`${colName}/auto_${autoId++}`);
          await ref.set(data);
          return ref;
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, opts) => ref.set(data, opts),
        delete: (ref) => ref.delete(),
      };
      return await fn(tx);
    },
  };
}

// 1. Per-UID wallet provisioning lock prevents concurrent PSA creation and respects token ownership
{
  const db = createMockDb();
  const token1 = await acquireWalletProvisioningLock("uid_lock_1", 60_000, db);
  assert.ok(token1);

  await assert.rejects(
    () => acquireWalletProvisioningLock("uid_lock_1", 60_000, db),
    (err) => err?.details?.code === "WALLET_PROVISIONING_IN_PROGRESS",
  );

  // Wrong token cannot delete another caller's lock
  await releaseWalletProvisioningLock("uid_lock_1", "wrong-token", db);
  assert.equal(db.store.has("wallet_provisioning_locks/uid_lock_1"), true);

  // Matching token releases cleanly
  await releaseWalletProvisioningLock("uid_lock_1", token1, db);
  assert.equal(db.store.has("wallet_provisioning_locks/uid_lock_1"), false);

  // Expired locks can be reclaimed immediately
  db.store.set("wallet_provisioning_locks/uid_lock_2", {
    uid: "uid_lock_2",
    lockToken: "stale-token",
    expiresAtMs: Date.now() - 5000,
  });
  const token2 = await acquireWalletProvisioningLock("uid_lock_2", 60_000, db);
  assert.notEqual(token2, "stale-token");
}

// 2. Mandatory client idempotencyKey validation
{
  for (const bad of [undefined, null, "", "short", "has space chars!", "bad/chars?"]) {
    assert.throws(
      () => assertValidClientIdempotencyKey(bad, "withdraw"),
      (err) => err?.details?.code === "MISSING_IDEMPOTENCY_KEY",
    );
  }
  const good = assertValidClientIdempotencyKey(
    "550e8400-e29b-41d4-a716-446655440000",
    "p2p_transfer",
  );
  assert.equal(good, "550e8400-e29b-41d4-a716-446655440000");
}

// 3. Padi reverse_withdrawal delegates to unified reverseFailedWithdrawalOnce when walletEnabled=true
{
  const db = createMockDb();
  let calledWith = null;
  const mockReverse = async (params) => {
    calledWith = params;
    return { refundedNow: true, alreadyTerminal: false, refundNaira: 2510 };
  };

  const blocked = await executeDisputeAction({
    db,
    decision: { action: "reverse_withdrawal" },
    uid: "uid_rev_1",
    disputeId: "disp_rev_1",
    txn: { tx_ref: "pwkwd_rev_1", amount: 2500, fee: 10 },
    reverseFailedWithdrawalOnce: mockReverse,
    walletEnabled: false,
  });
  assert.equal(blocked.executed, false);
  assert.equal(blocked.reason, "WALLET_NOT_LIVE");
  assert.equal(calledWith, null);

  const liveRes = await executeDisputeAction({
    db,
    decision: { action: "reverse_withdrawal" },
    uid: "uid_rev_1",
    disputeId: "disp_rev_1",
    txn: { tx_ref: "pwkwd_rev_1", amount: 2500, fee: 10 },
    reverseFailedWithdrawalOnce: mockReverse,
    walletEnabled: true,
  });
  assert.equal(liveRes.executed, true);
  assert.equal(liveRes.delegated, true);
  assert.equal(calledWith?.uid, "uid_rev_1");
  assert.equal(calledWith?.reference, "pwkwd_rev_1");
  assert.equal(calledWith?.source, "padi_dispute");
  assert.equal(db.store.get("owed_refunds/pwkwd_rev_1")?.status, "SETTLED");
}

console.log("test_phase4_hardening.mjs: PASS");
