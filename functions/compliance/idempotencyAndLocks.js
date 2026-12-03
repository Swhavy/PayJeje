import crypto from "node:crypto";
import admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";

const DEFAULT_WALLET_LOCK_TTL_MS = 60_000;
const CLIENT_IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9_\-:]{8,128}$/;

/**
 * Validates that a client-supplied idempotencyKey is a non-empty 8-128 char token.
 */
export function assertValidClientIdempotencyKey(rawKey, operationName = "transaction") {
  const clean = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!clean || !CLIENT_IDEMPOTENCY_KEY_RE.test(clean)) {
    throw new HttpsError(
      "invalid-argument",
      "A valid idempotencyKey is required for this transaction.",
      { code: "MISSING_IDEMPOTENCY_KEY", operation: operationName },
    );
  }
  return clean;
}

/**
 * Acquires a short-lived Firestore transaction lease per UID in `wallet_provisioning_locks/{uid}`
 * so concurrent createWallet / retryCreateWallet calls cannot create duplicate Flutterwave PSAs.
 */
export async function acquireWalletProvisioningLock(
  uid,
  ttlMs = DEFAULT_WALLET_LOCK_TTL_MS,
  dbInstance,
) {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || !dbInstance) {
    throw new HttpsError("invalid-argument", "UID and Firestore instance are required for wallet lock.");
  }

  const lockRef = dbInstance.collection("wallet_provisioning_locks").doc(cleanUid);
  const lockToken = crypto.randomUUID();
  const nowMs = Date.now();

  await dbInstance.runTransaction(async (tx) => {
    const snap = await tx.get(lockRef);
    const existing = snap.exists ? snap.data() || {} : null;
    if (existing && Number(existing.expiresAtMs || 0) > nowMs) {
      throw new HttpsError(
        "aborted",
        "Wallet provisioning is already in progress. Please wait a moment and try again.",
        { code: "WALLET_PROVISIONING_IN_PROGRESS" },
      );
    }

    tx.set(lockRef, {
      uid: cleanUid,
      lockToken,
      acquiredAtMs: nowMs,
      expiresAtMs: nowMs + Math.max(1000, Number(ttlMs) || DEFAULT_WALLET_LOCK_TTL_MS),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  return lockToken;
}

/**
 * Releases `wallet_provisioning_locks/{uid}` only if the caller still owns `lockToken`.
 */
export async function releaseWalletProvisioningLock(uid, lockToken, dbInstance) {
  const cleanUid = String(uid || "").trim();
  const cleanToken = String(lockToken || "").trim();
  if (!cleanUid || !cleanToken || !dbInstance) return;

  const lockRef = dbInstance.collection("wallet_provisioning_locks").doc(cleanUid);
  try {
    await dbInstance.runTransaction(async (tx) => {
      const snap = await tx.get(lockRef);
      if (!snap.exists) return;
      if (snap.data()?.lockToken === cleanToken) {
        tx.delete(lockRef);
      }
    });
  } catch {
    // Non-fatal cleanup; TTL expiry prevents deadlocks.
  }
}
