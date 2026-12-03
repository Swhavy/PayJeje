import crypto from "node:crypto";

const HONORIFIC_NOISE_TOKENS = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "chief",
  "engr",
  "alhaji",
  "alh",
  "hajia",
  "pastor",
  "prof",
  "barr",
  "hon",
  "paywaka",
]);

/**
 * Masks an account number so only the last 4 digits are ever exposed in logs/docs.
 */
export function maskAccountNumber(accountNumber) {
  const digits = String(accountNumber || "").replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `******${digits.slice(-4)}`;
}

/**
 * Computes an opaque cache document ID for `resolved_bank_accounts` so raw NUBANs
 * never appear in Firestore document IDs or paths.
 */
export function computeAccountCacheId(bankCode, accountNumber) {
  const cleanBank = String(bankCode || "").trim();
  const cleanAcct = String(accountNumber || "").trim();
  const digest = crypto
    .createHash("sha256")
    .update(`${cleanBank}:${cleanAcct}`)
    .digest("hex")
    .slice(0, 32);
  return `acct_${digest}`;
}

/**
 * Normalizes a legal/bank account name into comparable tokens, stripping diacritics
 * and common honorific/platform prefixes.
 */
export function normalizeAccountNameTokens(rawName) {
  return String(rawName || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s./-]/g, " ")
    .split(/[\s./-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !HONORIFIC_NOISE_TOKENS.has(t));
}

/**
 * Computes non-blocking token-overlap match between a resolved destination bank account
 * holder name and the PayWaka user's verified/profile name.
 */
export function computeBankAccountNameMatch({
  resolvedAccountName,
  userNames = {},
} = {}) {
  const cleanResolved = String(resolvedAccountName || "").trim();
  if (!cleanResolved) {
    return { nameMatchesUser: null, overlapCount: 0, matchedTokens: [] };
  }

  const resolvedTokenSet = new Set(normalizeAccountNameTokens(cleanResolved));
  if (resolvedTokenSet.size === 0) {
    return { nameMatchesUser: null, overlapCount: 0, matchedTokens: [] };
  }

  const verifiedTokens = [
    ...normalizeAccountNameTokens(userNames?.verifiedFirstName),
    ...normalizeAccountNameTokens(userNames?.verifiedMiddleName),
    ...normalizeAccountNameTokens(userNames?.verifiedLastName),
  ];
  const fallbackTokens = [
    ...normalizeAccountNameTokens(userNames?.firstName),
    ...normalizeAccountNameTokens(userNames?.lastName),
  ];
  const userTokens = verifiedTokens.length > 0 ? verifiedTokens : fallbackTokens;

  if (userTokens.length === 0) {
    return { nameMatchesUser: null, overlapCount: 0, matchedTokens: [] };
  }

  const userTokenSet = new Set(userTokens);
  const matchedTokens = [];
  for (const tok of userTokenSet) {
    if (resolvedTokenSet.has(tok)) {
      matchedTokens.push(tok);
    }
  }

  const requiredMatches = Math.min(2, userTokenSet.size);
  return {
    nameMatchesUser: matchedTokens.length >= requiredMatches,
    overlapCount: matchedTokens.length,
    matchedTokens,
  };
}

/**
 * Creates the server-side bank account resolution service with:
 * - strict v2 authentication & 10-digit NUBAN validation
 * - per-UID rolling rate limiting
 * - 15-minute opaque cache in `resolved_bank_accounts` (no raw account numbers persisted)
 */
export function createBankAccountService({
  db,
  admin,
  logger = console,
  HttpsError,
  getFlwSecretKey,
  fetchFn = null,
  cacheTtlMs = 15 * 60 * 1000,
  rateLimitMaxCalls = 15,
  rateLimitWindowMs = 10 * 60 * 1000,
}) {
  async function enforceResolveRateLimit(uid) {
    const rateRef = db.collection("resolved_bank_accounts").doc(`rl_${uid}`);
    const nowMs = Date.now();
    const cutoffMs = nowMs - rateLimitWindowMs;

    await db.runTransaction(async (t) => {
      const snap = await t.get(rateRef);
      const data = snap.exists ? snap.data() || {} : {};
      const recent = (Array.isArray(data.timestampsMs) ? data.timestampsMs : [])
        .map((n) => Number(n))
        .filter((ts) => Number.isFinite(ts) && ts > cutoffMs);

      if (recent.length >= rateLimitMaxCalls) {
        throw new HttpsError(
          "resource-exhausted",
          "Too many account verification requests. Please wait a few minutes and try again.",
          { code: "RATE_LIMIT_EXCEEDED" },
        );
      }

      recent.push(nowMs);
      const expiresAtMs = nowMs + rateLimitWindowMs;
      t.set(
        rateRef,
        {
          uid,
          timestampsMs: recent,
          expiresAt: admin.firestore.Timestamp.fromMillis(expiresAtMs),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    });
  }

  async function resolveBankAccountCore({
    uid,
    accountBank,
    accountNumber,
    skipRateLimit = false,
    fetchFn: callFetch = null,
  } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) {
      throw new HttpsError("unauthenticated", "Authentication is required to verify bank accounts.");
    }

    const cleanBank = String(accountBank || "").trim();
    const cleanAcct = String(accountNumber || "").trim();

    if (!cleanBank || !/^\d{10}$/.test(cleanAcct)) {
      throw new HttpsError(
        "invalid-argument",
        "Please provide a valid bank code and 10-digit account number.",
      );
    }

    if (!skipRateLimit) {
      await enforceResolveRateLimit(cleanUid);
    }

    const cacheId = computeAccountCacheId(cleanBank, cleanAcct);
    const cacheRef = db.collection("resolved_bank_accounts").doc(cacheId);
    const nowMs = Date.now();

    try {
      const cachedSnap = await cacheRef.get();
      if (cachedSnap.exists) {
        const cached = cachedSnap.data() || {};
        if (
          typeof cached.accountName === "string" &&
          cached.accountName.trim() &&
          Number(cached.expiresAtMs || 0) > nowMs
        ) {
          return {
            account_number: cleanAcct,
            account_name: cached.accountName.trim(),
            cached: true,
          };
        }
      }
    } catch (cacheReadErr) {
      logger?.warn?.(
        `[BankResolve] Cache read skipped for ${cleanBank} (${maskAccountNumber(cleanAcct)}):`,
        cacheReadErr?.message || cacheReadErr,
      );
    }

    const activeFetch = callFetch || fetchFn || globalThis.fetch;
    if (typeof activeFetch !== "function") {
      throw new HttpsError("internal", "HTTP fetch is unavailable for bank account verification.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await activeFetch("https://api.flutterwave.com/v3/accounts/resolve", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${getFlwSecretKey()}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          account_number: cleanAcct,
          account_bank: cleanBank,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const data = await response.json().catch(() => ({}));
      const resolvedName = String(data?.data?.account_name || "").trim();

      if (!response.ok || data?.status !== "success" || !resolvedName) {
        logger?.warn?.(
          `[BankResolve] Resolution failed for bank=${cleanBank} acct=${maskAccountNumber(cleanAcct)}: ${data?.message || response.status}`,
        );
        throw new HttpsError(
          "not-found",
          data?.message || "Could not verify account details. Please check the bank and account number.",
        );
      }

      const expiresAtMs = Date.now() + cacheTtlMs;
      await cacheRef
        .set(
          {
            bankCode: cleanBank,
            maskedAccountNumber: maskAccountNumber(cleanAcct),
            accountName: resolvedName,
            cachedAtMs: Date.now(),
            expiresAtMs,
            expiresAt: admin.firestore.Timestamp.fromMillis(expiresAtMs),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        )
        .catch((cacheWriteErr) => {
          logger?.warn?.(
            `[BankResolve] Cache write skipped for ${cleanBank} (${maskAccountNumber(cleanAcct)}):`,
            cacheWriteErr?.message || cacheWriteErr,
          );
        });

      return {
        account_number: cleanAcct,
        account_name: resolvedName,
        cached: false,
      };
    } catch (err) {
      clearTimeout(timeout);
      if (err instanceof HttpsError || (err?.code && err?.name === "HttpsError")) {
        throw err;
      }
      if (err?.name === "AbortError") {
        logger?.warn?.(
          `[BankResolve] Timeout resolving bank=${cleanBank} acct=${maskAccountNumber(cleanAcct)}`,
        );
        throw new HttpsError(
          "deadline-exceeded",
          "Account verification timed out. Please try again.",
        );
      }
      logger?.error?.(
        `[BankResolve] Unexpected error for bank=${cleanBank} acct=${maskAccountNumber(cleanAcct)}:`,
        err?.message || err,
      );
      throw new HttpsError(
        "unavailable",
        "Unable to verify account details right now. Please try again.",
      );
    }
  }

  return {
    enforceResolveRateLimit,
    resolveBankAccountCore,
  };
}
