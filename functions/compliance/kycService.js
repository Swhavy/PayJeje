import crypto from "node:crypto";
import {
  ensureKycSystemSettings,
  getKycTierLabel,
  normalizeKycTier,
} from "./kycTiers.js";

const MAX_FAILED_ATTEMPTS_24H = 3;
const ATTEMPT_WINDOW_MS = 24 * 60 * 60 * 1000;
const MIN_ADULT_AGE_YEARS = 18;
const MIN_BIRTH_YEAR = 1900;

const MONTH_ABBR_MAP = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Normalizes DOB strings from user input (`YYYY-MM-DD`) or Flutterwave/NIBSS responses
 * (`YYYY-MM-DD`, `DD-MM-YYYY`, `DD-MMM-YYYY`, `YYYY/MM/DD`) into canonical `YYYY-MM-DD`.
 * Never log the return value.
 */
export function normalizeProviderDob(rawDob) {
  const s = String(rawDob || "").trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (isValidCalendarDate(y, mo, d)) {
      return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return null;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (isValidCalendarDate(y, mo, d)) {
      return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return null;
  }

  // DD-MMM-YYYY (common NIBSS format e.g. "12-Apr-1998")
  m = /^(\d{1,2})[-\s/]([A-Za-z]{3,4})[-\s/](\d{4})$/.exec(s);
  if (m) {
    const d = Number(m[1]);
    const mo = MONTH_ABBR_MAP[m[2].toLowerCase()];
    const y = Number(m[3]);
    if (mo && isValidCalendarDate(y, mo, d)) {
      return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return null;
}

/**
 * Validates strict YYYY-MM-DD date of birth and enforces Nigeria financial account 18+ age rule.
 */
export function validateAdultDob(dobStr, referenceDate = new Date()) {
  const s = String(dobStr || "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!match) {
    return { valid: false, error: "Date of birth must be in YYYY-MM-DD format." };
  }

  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!isValidCalendarDate(y, m, d)) {
    return { valid: false, error: "Please enter a valid calendar date of birth." };
  }
  if (y < MIN_BIRTH_YEAR) {
    return { valid: false, error: "Birth year must be 1900 or later." };
  }

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth() + 1;
  const refDay = referenceDate.getUTCDate();
  if (y > refYear || (y === refYear && (m > refMonth || (m === refMonth && d > refDay)))) {
    return { valid: false, error: "Date of birth cannot be in the future." };
  }

  let age = refYear - y;
  if (refMonth < m || (refMonth === m && refDay < d)) {
    age -= 1;
  }

  if (age < MIN_ADULT_AGE_YEARS) {
    return { valid: false, error: "You must be at least 18 years old to verify your identity on PayWaka." };
  }

  return { valid: true, age, normalizedDob: s, error: null };
}

function tokenizeName(raw) {
  return String(raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s-]/g, " ")
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Fuzzy-matches submitted legal first/last names against provider BVN first/middle/last names
 * (case-insensitive, diacritics stripped, supports middle names and swapped order).
 */
export function doesLegalNameMatch(
  { submittedFirstName, submittedLastName } = {},
  { providerFirstName, providerMiddleName = "", providerLastName } = {},
) {
  const submittedTokens = [
    ...tokenizeName(submittedFirstName),
    ...tokenizeName(submittedLastName),
  ];
  const providerTokens = new Set([
    ...tokenizeName(providerFirstName),
    ...tokenizeName(providerMiddleName),
    ...tokenizeName(providerLastName),
  ]);

  if (submittedTokens.length < 2 || providerTokens.size < 2) {
    return false;
  }

  let matchedCount = 0;
  for (const tok of new Set(submittedTokens)) {
    if (providerTokens.has(tok)) {
      matchedCount += 1;
    }
  }

  return matchedCount >= 2;
}

/**
 * Computes irreversible keyed HMAC-SHA256 hash for sensitive KYC identifiers (BVN/NIN/DOB).
 */
export function computeKycIdHash(idType, value, pepper) {
  if (!pepper) {
    throw new Error("KYC_HASH_PEPPER is not configured.");
  }
  const cleanType = String(idType || "BVN").trim().toUpperCase();
  const cleanVal = String(value || "").trim();
  return crypto
    .createHmac("sha256", String(pepper))
    .update(`${cleanType}:${cleanVal}`)
    .digest("hex");
}

/**
 * Normalizes Nigerian mobile numbers (080..., 23480..., +23480...) to 080XXXXXXXX.
 */
export function normalizeNigerianPhone(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (/^0[789][01]\d{8}$/.test(digits)) {
    return digits;
  }
  if (/^234[789][01]\d{8}$/.test(digits)) {
    return `0${digits.slice(3)}`;
  }
  return null;
}

export function createKycService({
  db,
  admin,
  auth = null,
  logger = console,
  HttpsError,
  kycProvider,
  getKycPepper,
  createWalletFn,
  createVirtualAccountFn,
  sendWalletReadyEmailFn = null,
  notifyUserSafe = null,
  resolveSafeAppOrigin = null,
  sanctionsService = null,
  monitoringService = null,
  featureFlagsService = null,
}) {
  /**
   * Non-bypassable guard used before ANY Flutterwave PSA or static virtual account creation.
   */
  async function assertKycVerifiedForWallet(uid) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) {
      throw new HttpsError("invalid-argument", "User ID is required.");
    }
    const [userSnap, kycSnap] = await Promise.all([
      db.collection("users").doc(cleanUid).get(),
      db.collection("private_kyc").doc(cleanUid).get(),
    ]);
    if (!userSnap.exists) {
      throw new HttpsError("not-found", "User profile not found.");
    }
    const userData = userSnap.data() || {};
    const kycData = kycSnap.exists ? kycSnap.data() || {} : {};
    const tier = normalizeKycTier(userData.kycTier);

    if (tier < 1 || kycData.tier1Verified !== true) {
      throw new HttpsError(
        "failed-precondition",
        "Complete Tier 1 BVN verification to activate your PayWaka wallet and virtual account.",
        { code: "KYC_REQUIRED" },
      );
    }
    return { tier, userData, kycData };
  }

  async function recordKycAttemptFailure(uid, reasonCode) {
    const nowMs = Date.now();
    const attemptRef = db.collection("kyc_attempts").doc(uid);

    await db.runTransaction(async (t) => {
      const snap = await t.get(attemptRef);
      const data = snap.exists ? snap.data() || {} : {};
      const recent = (Array.isArray(data.failureTimestamps) ? data.failureTimestamps : [])
        .map((ts) => Number(ts))
        .filter((ts) => Number.isFinite(ts) && nowMs - ts < ATTEMPT_WINDOW_MS);
      recent.push(nowMs);
      t.set(
        attemptRef,
        {
          uid,
          failureTimestamps: recent,
          lastFailureCode: String(reasonCode || "FAILED"),
          lastFailureAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    });

    await db
      .collection("admin_audit_logs")
      .add({
        actor: uid,
        category: "Compliance",
        action: "KYC_TIER1_ATTEMPT_FAILED",
        event: `Tier 1 BVN verification failed (${String(reasonCode || "FAILED")})`,
        targetUid: uid,
        details: { reasonCode: String(reasonCode || "FAILED") },
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        created_at: new Date().toISOString(),
      })
      .catch(() => {});
  }

  async function ensureWalletProvisionedAndNotify(uid, preUserData = {}) {
    if (featureFlagsService) {
      await featureFlagsService.assertWalletEnabled("wallet_provisioning");
    }
    const userRef = db.collection("users").doc(uid);
    let currentUser = { ...preUserData };

    if (!currentUser.accountReference) {
      const email = currentUser.userEmail || currentUser.email || "";
      const phone =
        currentUser.userPhone || currentUser.phoneNumber || currentUser.phonenumber || "";
      const firstName = currentUser.firstName || "PayWaka";
      const lastName = currentUser.lastName || "User";

      if (email && phone && typeof createWalletFn === "function") {
        const wRes = await createWalletFn(email, phone, firstName, lastName, "NG", uid);
        if (wRes?.status === "success" && wRes.accountReference && !currentUser.accountNumber) {
          if (typeof createVirtualAccountFn === "function") {
            await createVirtualAccountFn(wRes.accountReference, uid).catch((err) => {
              logger?.warn?.(`[KYC] createVirtualAccount after KYC warning for ${uid}:`, err?.message || err);
            });
          }
        }
      }
    } else if (!currentUser.accountNumber && typeof createVirtualAccountFn === "function") {
      await createVirtualAccountFn(currentUser.accountReference, uid).catch((err) => {
        logger?.warn?.(`[KYC] createVirtualAccount retry warning for ${uid}:`, err?.message || err);
      });
    }

    const [freshUserSnap, privateSnap] = await Promise.all([
      userRef.get(),
      db.collection("private_kyc").doc(uid).get(),
    ]);
    const freshUser = freshUserSnap.exists ? freshUserSnap.data() || {} : currentUser;
    const privateData = privateSnap.exists ? privateSnap.data() || {} : {};

    const accountNumber = freshUser.accountNumber || null;
    const bankName = freshUser.bankName || "Wema Bank PLC";

    if (accountNumber && !privateData.walletReadyEmailSentAt) {
      await db
        .collection("private_kyc")
        .doc(uid)
        .set(
          {
            walletReadyEmailSentAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );

      const userEmail = freshUser.userEmail || freshUser.email || "";
      const displayName =
        `${freshUser.firstName || ""} ${freshUser.lastName || ""}`.trim() ||
        freshUser.userName ||
        "PayWaka Member";

      if (userEmail && typeof sendWalletReadyEmailFn === "function") {
        await sendWalletReadyEmailFn({
          to: userEmail,
          displayName,
          email: userEmail,
          bankName,
          accountNumber,
          tierLabel: getKycTierLabel(freshUser.kycTier || 1),
        }).catch((err) => {
          logger?.warn?.(`[KYC] Wallet-ready email skipped for ${uid}:`, err?.message || err);
        });
      }

      if (typeof notifyUserSafe === "function") {
        await notifyUserSafe({
          uid,
          title: "Your PayWaka account is ready",
          message: `BVN verified! Your ${bankName} virtual account is active under Tier 1 limits (₦50,000 single / ₦300,000 daily).`,
          type: "success",
          category: "wallet",
          link: "/wallet",
        }).catch(() => {});
      }
    }

    return {
      accountNumber,
      bankName,
      accountReference: freshUser.accountReference || null,
    };
  }

  /**
   * Step 1 of Tier 1 BVN Verification:
   * - Requires verified email (`EMAIL_NOT_VERIFIED` otherwise)
   * - Respects `system_settings/kyc_tiers.kycEnabled`
   * - Enforces 18+ DOB, BVN-only format, and 3-failure/24h rate limit
   * - Never writes raw BVN to Firestore or logs
   */
  async function initiateTier1KycCore({
    authContext,
    data = {},
    rawOrigin = "",
    customFetch = null,
  }) {
    const uid = authContext?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Authentication required to verify your identity.");
    }
    if (featureFlagsService) {
      await featureFlagsService.assertWalletEnabled("initiate_tier1_kyc");
    }

    const emailVerifiedFromToken = authContext?.token?.email_verified === true;
    let isEmailVerified = emailVerifiedFromToken;
    if (!isEmailVerified && auth && typeof auth.getUser === "function") {
      const authRecord = await auth.getUser(uid).catch(() => null);
      isEmailVerified = authRecord?.emailVerified === true;
    }
    if (!isEmailVerified) {
      throw new HttpsError(
        "failed-precondition",
        "Please verify your email address before completing BVN verification.",
        { code: "EMAIL_NOT_VERIFIED" },
      );
    }

    const kycSettings = await ensureKycSystemSettings(db, admin);
    if (kycSettings.kycEnabled === false) {
      throw new HttpsError(
        "failed-precondition",
        "BVN identity verification is temporarily unavailable while provider activation completes.",
        { code: "KYC_DISABLED" },
      );
    }

    const userRef = db.collection("users").doc(uid);
    const [userSnap, existingKycSnap, attemptSnap] = await Promise.all([
      userRef.get(),
      db.collection("private_kyc").doc(uid).get(),
      db.collection("kyc_attempts").doc(uid).get(),
    ]);

    if (!userSnap.exists) {
      throw new HttpsError("not-found", "User profile not found.");
    }
    const userData = userSnap.data() || {};
    const existingKyc = existingKycSnap.exists ? existingKycSnap.data() || {} : {};
    const currentTier = normalizeKycTier(userData.kycTier);

    if (currentTier >= 1 && existingKyc.tier1Verified === true) {
      const provisioned = await ensureWalletProvisionedAndNotify(uid, userData);
      return {
        status: "already_verified",
        kycTier: currentTier,
        accountNumber: provisioned.accountNumber,
        bankName: provisioned.bankName,
      };
    }

    const nowMs = Date.now();
    const attemptData = attemptSnap.exists ? attemptSnap.data() || {} : {};
    const recentFailures = (
      Array.isArray(attemptData.failureTimestamps) ? attemptData.failureTimestamps : []
    )
      .map((ts) => Number(ts))
      .filter((ts) => Number.isFinite(ts) && nowMs - ts < ATTEMPT_WINDOW_MS);

    if (recentFailures.length >= MAX_FAILED_ATTEMPTS_24H) {
      await db
        .collection("admin_audit_logs")
        .add({
          actor: uid,
          category: "Compliance",
          action: "KYC_RATE_LIMITED",
          event: "User exceeded 3 failed Tier 1 BVN verification attempts within 24 hours",
          targetUid: uid,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          created_at: new Date().toISOString(),
        })
        .catch(() => {});

      throw new HttpsError(
        "resource-exhausted",
        "You have reached the maximum of 3 BVN verification attempts in 24 hours. Please try again later or contact support@paywakaapp.com.",
        { code: "KYC_RATE_LIMITED" },
      );
    }

    // Tier 1 at launch supports BVN ONLY (Correction 2)
    const idType = String(data.idType || "BVN").trim().toUpperCase();
    if (idType !== "BVN") {
      throw new HttpsError(
        "invalid-argument",
        "Only 11-digit BVN verification is supported for Tier 1 activation at launch.",
        { code: "BVN_ONLY" },
      );
    }

    const cleanBvn = String(data.bvn || "").replace(/\D/g, "");
    if (!/^\d{11}$/.test(cleanBvn)) {
      throw new HttpsError(
        "invalid-argument",
        "Please enter a valid 11-digit Bank Verification Number (BVN).",
      );
    }

    const submittedFirstName = String(data.firstName || userData.firstName || "").trim();
    const submittedLastName = String(data.lastName || userData.lastName || "").trim();
    if (submittedFirstName.length < 2 || submittedLastName.length < 2) {
      throw new HttpsError(
        "invalid-argument",
        "Your legal first and last names are required for BVN verification.",
      );
    }

    const rawPhone = data.phoneNumber || data.phone || userData.userPhone || userData.phoneNumber || "";
    const normalizedPhone = normalizeNigerianPhone(rawPhone);
    if (!normalizedPhone) {
      throw new HttpsError(
        "invalid-argument",
        "Please enter a valid Nigerian mobile number (e.g. 08012345678).",
      );
    }

    const dobCheck = validateAdultDob(data.dob || data.dateOfBirth || userData.dateOfBirth || userData.dob);
    if (!dobCheck.valid) {
      throw new HttpsError("invalid-argument", dobCheck.error, { code: "AGE_GATE_18" });
    }

    const pepper = typeof getKycPepper === "function" ? getKycPepper() : "";
    const idHash = computeKycIdHash("BVN", cleanBvn, pepper);
    const maskedLast4 = `***${cleanBvn.slice(-4)}`;

    const appOrigin =
      typeof resolveSafeAppOrigin === "function"
        ? resolveSafeAppOrigin(rawOrigin)
        : "https://paywakaapp.com";
    const callbackUrl = `${appOrigin}/auth/verify-kyc`;

    const initRes = await kycProvider.initiateBvnConsent(
      {
        bvn: cleanBvn,
        firstName: submittedFirstName,
        lastName: submittedLastName,
        redirectUrl: callbackUrl,
      },
      customFetch ? { fetchFn: customFetch } : {},
    );

    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(nowMs + 60 * 60 * 1000),
    );

    // Raw BVN is NEVER written to Firestore.
    await db
      .collection("kyc_verifications")
      .doc(initRes.reference)
      .set({
        reference: initRes.reference,
        uid,
        provider: initRes.provider,
        idType: "BVN",
        idHash,
        maskedLast4,
        submittedFirstName,
        submittedLastName,
        submittedDob: dobCheck.normalizedDob,
        submittedPhone: normalizedPhone,
        status: "PENDING_CONSENT",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        expiresAt,
      });

    return {
      status: "redirect_required",
      provider: initRes.provider,
      reference: initRes.reference,
      redirectUrl: initRes.redirectUrl,
    };
  }

  /**
   * Step 2 of Tier 1 BVN Verification:
   * Verifies Flutterwave consent reference, checks name/DOB/18+ match, writes hashed/masked
   * record to `private_kyc/{uid}`, upgrades `kycTier` to 1, provisions PSA, and emails user.
   */
  async function completeTier1KycCore({
    uid = null,
    reference,
    source = "callable",
    customFetch = null,
  }) {
    const cleanRef = String(reference || "").trim();
    if (!cleanRef) {
      throw new HttpsError("invalid-argument", "Verification reference is required.");
    }
    if (featureFlagsService) {
      await featureFlagsService.assertWalletEnabled("complete_tier1_kyc");
    }

    const verifRef = db.collection("kyc_verifications").doc(cleanRef);
    const verifSnap = await verifRef.get();
    if (!verifSnap.exists) {
      throw new HttpsError("not-found", "KYC verification session not found.");
    }
    const verifData = verifSnap.data() || {};
    const targetUid = verifData.uid;

    if (uid && targetUid !== uid) {
      throw new HttpsError(
        "permission-denied",
        "You are not authorized to complete this verification reference.",
      );
    }

    if (verifData.status === "COMPLETED") {
      const uSnap = await db.collection("users").doc(targetUid).get();
      const uData = uSnap.exists ? uSnap.data() || {} : {};
      const provisioned = await ensureWalletProvisionedAndNotify(targetUid, uData);
      return {
        status: "verified",
        alreadyCompleted: true,
        kycTier: normalizeKycTier(uData.kycTier || 1),
        accountNumber: provisioned.accountNumber,
        bankName: provisioned.bankName,
      };
    }

    const verifyRes = await kycProvider.verifyBvnConsent(
      { reference: cleanRef },
      customFetch ? { fetchFn: customFetch } : {},
    );

    const providerStatusUpper = String(verifyRes.status || "").toUpperCase();
    if (["PENDING", "NEW", "INITIATED"].includes(providerStatusUpper)) {
      return {
        status: "pending",
        message: "BVN consent has not been completed yet. Please finish authorizing on NIBSS.",
      };
    }

    const isApprovedStatus = ["COMPLETED", "VERIFIED", "SUCCESSFUL", "APPROVED", "SUCCESS"].includes(
      providerStatusUpper,
    );
    if (!isApprovedStatus) {
      await verifRef.set(
        {
          status: "FAILED",
          failureReasonCode: `PROVIDER_${providerStatusUpper || "DECLINED"}`,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await recordKycAttemptFailure(targetUid, `PROVIDER_${providerStatusUpper || "DECLINED"}`);
      throw new HttpsError(
        "failed-precondition",
        "BVN consent verification was declined or cancelled. Please try again.",
        { code: "KYC_PROVIDER_DECLINED" },
      );
    }

    const normalizedProviderDob = normalizeProviderDob(verifyRes.dateOfBirth);
    const providerDobCheck = normalizedProviderDob ? validateAdultDob(normalizedProviderDob) : { valid: false };
    const dobMatches = Boolean(normalizedProviderDob && normalizedProviderDob === verifData.submittedDob);
    const nameMatches = doesLegalNameMatch(
      {
        submittedFirstName: verifData.submittedFirstName,
        submittedLastName: verifData.submittedLastName,
      },
      {
        providerFirstName: verifyRes.firstName,
        providerMiddleName: verifyRes.middleName,
        providerLastName: verifyRes.lastName,
      },
    );

    if (!providerDobCheck.valid) {
      await verifRef.set(
        {
          status: "FAILED",
          failureReasonCode: "AGE_UNDER_18",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await recordKycAttemptFailure(targetUid, "AGE_UNDER_18");
      throw new HttpsError(
        "failed-precondition",
        "PayWaka accounts require users to be at least 18 years old.",
        { code: "AGE_GATE_18" },
      );
    }

    if (!dobMatches || !nameMatches) {
      const code = !nameMatches ? "NAME_MISMATCH" : "DOB_MISMATCH";
      await verifRef.set(
        {
          status: "FAILED",
          failureReasonCode: code,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await recordKycAttemptFailure(targetUid, code);
      throw new HttpsError(
        "failed-precondition",
        "Your BVN details did not match the legal name or date of birth submitted. Please review and try again.",
        { code: "KYC_MISMATCH" },
      );
    }

    const pepper = typeof getKycPepper === "function" ? getKycPepper() : "";
    const dobHash = computeKycIdHash("DOB", normalizedProviderDob, pepper);

    const privateKycRef = db.collection("private_kyc").doc(targetUid);
    const userRef = db.collection("users").doc(targetUid);
    const legacyBvnDocRef = userRef.collection("KYC").doc("bvnGenerated");
    const now = admin.firestore.FieldValue.serverTimestamp();

    await db.runTransaction(async (t) => {
      const uSnap = await t.get(userRef);
      if (!uSnap.exists) {
        throw new HttpsError("not-found", "User profile not found.");
      }

      // Raw BVN/NIN and raw provider DOB are NEVER written to user-readable docs.
      t.set(
        privateKycRef,
        {
          uid: targetUid,
          idType: "BVN",
          idHash: verifData.idHash,
          maskedLast4: verifyRes.bvnLast4 || verifData.maskedLast4,
          verifiedFirstName: verifData.submittedFirstName,
          verifiedLastName: verifData.submittedLastName,
          dobHash,
          tier1Verified: true,
          provider: verifData.provider || "flutterwave_bvn_consent",
          providerRef: cleanRef,
          verifiedAt: now,
          updatedAt: now,
        },
        { merge: true },
      );

      t.set(
        userRef,
        {
          kycTier: 1,
          kycStatus: "verified",
          firstName: verifData.submittedFirstName,
          lastName: verifData.submittedLastName,
          ...(verifData.submittedPhone ? { userPhone: verifData.submittedPhone } : {}),
          kycVerifiedAt: now,
          updatedAt: now,
        },
        { merge: true },
      );

      t.set(
        verifRef,
        {
          status: "COMPLETED",
          completedVia: source,
          completedAt: now,
          updatedAt: now,
        },
        { merge: true },
      );

      t.delete(legacyBvnDocRef);
    });

    if (monitoringService?.checkLinkedAccountsOnKycCore) {
      await monitoringService
        .checkLinkedAccountsOnKycCore({
          uid: targetUid,
          idHash: verifData.idHash,
          normalizedPhone: verifData.submittedPhone,
        })
        .catch((err) =>
          logger?.warn?.(
            `[KYC] Linked-accounts check warning for ${targetUid}:`,
            err?.message || err,
          ),
        );
    }

    if (sanctionsService?.screenUserForSanctionsCore) {
      await sanctionsService
        .screenUserForSanctionsCore({
          uid: targetUid,
          firstName: verifData.submittedFirstName,
          middleName: verifyRes.middleName || "",
          lastName: verifData.submittedLastName,
          dob: normalizedProviderDob,
          dobHash,
          source: "tier1_kyc",
        })
        .catch((err) =>
          logger?.warn?.(
            `[KYC] Sanctions screen warning for ${targetUid}:`,
            err?.message || err,
          ),
        );
    }

    const updatedUserSnap = await userRef.get();
    const provisioned = await ensureWalletProvisionedAndNotify(
      targetUid,
      updatedUserSnap.exists ? updatedUserSnap.data() || {} : {},
    );

    return {
      status: "verified",
      kycTier: 1,
      kycTierLabel: getKycTierLabel(1),
      accountNumber: provisioned.accountNumber,
      bankName: provisioned.bankName,
    };
  }

  /**
   * Handles Flutterwave `bvn.completed` webhooks without writing raw BVN/NIN/DOB PII.
   */
  async function handleBvnCompletedWebhook(payload = {}) {
    if (featureFlagsService && !(await featureFlagsService.isWalletEnabled())) {
      logger?.warn?.("[KYC Webhook] Ignoring bvn.completed while walletEnabled=false.");
      return { statusCode: 200, body: "wallet_not_live_ignored", ignored: true };
    }
    const txData = payload?.data || {};
    const reference = String(
      txData.reference ||
        txData.bvn_data?.reference ||
        payload?.reference ||
        "",
    ).trim();

    if (!reference) {
      logger?.warn?.("[KYC Webhook] Ignoring bvn.completed webhook without reference.");
      return { statusCode: 200, body: "Ignored" };
    }

    const verifSnap = await db.collection("kyc_verifications").doc(reference).get();
    if (!verifSnap.exists) {
      logger?.warn?.(`[KYC Webhook] No matching kyc_verifications session for ref=${reference}`);
      return { statusCode: 200, body: "Reference not found" };
    }

    try {
      await completeTier1KycCore({ reference, source: "webhook" });
    } catch (err) {
      logger?.warn?.(`[KYC Webhook] bvn.completed completion notice for ref=${reference}:`, err?.message || err);
    }
    return { statusCode: 200, body: "success" };
  }

  return {
    assertKycVerifiedForWallet,
    initiateTier1KycCore,
    completeTier1KycCore,
    handleBvnCompletedWebhook,
    ensureWalletProvisionedAndNotify,
  };
}
