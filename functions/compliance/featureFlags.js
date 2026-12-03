/**
 * Runtime feature flags backed by `system_settings/features`.
 * Fails closed (`walletEnabled === false`) whenever the document or field
 * is missing or anything other than boolean `true`.
 */

export const WALLET_NOT_LIVE_CODE = "WALLET_NOT_LIVE";
export const WALLET_NOT_LIVE_MESSAGE =
  "PayWaka wallets and bill payments are coming soon.";
export const FEATURES_COLLECTION = "system_settings";
export const FEATURES_DOC_ID = "features";

/**
 * Strictly parses a `system_settings/features` document payload.
 * Never coerces strings, numbers, or missing values to `true`.
 */
export function parseWalletEnabledDoc(data) {
  return data?.walletEnabled === true;
}

export function createFeatureFlagsService({ db, HttpsError, cacheTtlMs = 5000 }) {
  let cachedWalletEnabled = null;
  let cachedAtMs = 0;

  function shouldBypassCache(forceRefresh = false) {
    if (forceRefresh || cacheTtlMs <= 0) return true;
    if (process.env.FUNCTIONS_EMULATOR === "true") return true;
    if (process.env.NODE_ENV === "test") return true;
    return false;
  }

  function invalidateCache() {
    cachedWalletEnabled = null;
    cachedAtMs = 0;
  }

  async function isWalletEnabled({ forceRefresh = false } = {}) {
    const nowMs = Date.now();
    if (
      !shouldBypassCache(forceRefresh) &&
      cachedWalletEnabled !== null &&
      nowMs - cachedAtMs < cacheTtlMs
    ) {
      return cachedWalletEnabled;
    }

    const snap = await db
      .collection(FEATURES_COLLECTION)
      .doc(FEATURES_DOC_ID)
      .get();

    const enabled = snap.exists ? parseWalletEnabledDoc(snap.data()) : false;
    cachedWalletEnabled = enabled;
    cachedAtMs = nowMs;
    return enabled;
  }

  async function assertWalletEnabled(actionLabel = "") {
    const enabled = await isWalletEnabled();
    if (!enabled) {
      throw new HttpsError("failed-precondition", WALLET_NOT_LIVE_MESSAGE, {
        code: WALLET_NOT_LIVE_CODE,
        action: actionLabel || null,
      });
    }
    return true;
  }

  return {
    isWalletEnabled,
    assertWalletEnabled,
    invalidateCache,
  };
}
