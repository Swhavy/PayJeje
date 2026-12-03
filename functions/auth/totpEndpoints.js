import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  generateTotpSecret,
  buildOtpAuthUri,
  verifyTotpCode,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  consumeRecoveryCode,
} from "../totpService.js";

const TOTP_MAX_ATTEMPTS = 5;
const TOTP_LOCKOUT_MS = 15 * 60 * 1000;
const TOTP_REAUTH_WINDOW_SECONDS = 5 * 60;

export function createTotpEndpoints({
  db,
  admin,
  ALL_PIN_SECRETS,
  TOTP_ENCRYPTION_KEY_SECRET = null,
  getTotpEncryptionKey,
  notifyUserSafe,
}) {
  const TOTP_SECRETS = [
    ...(ALL_PIN_SECRETS || []),
    ...(TOTP_ENCRYPTION_KEY_SECRET ? [TOTP_ENCRYPTION_KEY_SECRET] : []),
  ];

  async function isEmailVerifiedForRequest(request, uid) {
    if (request.auth?.token?.email_verified === true) return true;
    try {
      const authUser = await admin.auth().getUser(uid);
      return Boolean(authUser?.emailVerified);
    } catch {
      return false;
    }
  }

  const initTotpSetup = onCall(
    { cors: true, secrets: TOTP_SECRETS },
    async (request) => {
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError("unauthenticated", "Sign in required to configure 2FA.");
      }

      const emailVerified = await isEmailVerifiedForRequest(request, uid);
      if (!emailVerified) {
        throw new HttpsError(
          "failed-precondition",
          "Please verify your email address before enabling 2FA.",
        );
      }

      const authTime = Number(request.auth?.token?.auth_time || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      if (authTime > 0 && nowSec - authTime > TOTP_REAUTH_WINDOW_SECONDS) {
        throw new HttpsError(
          "failed-precondition",
          "REAUTH_REQUIRED: For your security, please confirm your password before configuring 2FA.",
        );
      }

      const totpDocRef = db
        .collection("users")
        .doc(uid)
        .collection("private_security")
        .doc("totp");
      const existingSnap = await totpDocRef.get();
      if (existingSnap.exists && existingSnap.data()?.status === "enabled") {
        throw new HttpsError(
          "failed-precondition",
          "Two-factor authentication is already enabled on this account.",
        );
      }

      const secretBase32 = generateTotpSecret(20);
      const encryptedSecret = encryptSecret(secretBase32, getTotpEncryptionKey());
      const userDocSnap = await db.collection("users").doc(uid).get();
      const userData = userDocSnap.exists ? userDocSnap.data() || {} : {};
      const accountLabel =
        request.auth?.token?.email ||
        userData.userEmail ||
        userData.userName ||
        uid;

      await totpDocRef.set({
        status: "pending",
        encryptedSecret,
        attempts: 0,
        lockedUntil: null,
        lastUsedStep: null,
        recoveryCodes: [],
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      const otpauthUri = buildOtpAuthUri({
        secret: secretBase32,
        accountLabel,
        issuer: "PayWaka",
      });

      return {
        status: "pending",
        otpauthUri,
        manualKey: secretBase32,
        issuer: "PayWaka",
      };
    },
  );

  const confirmTotpEnrollment = onCall(
    { cors: true, secrets: TOTP_SECRETS },
    async (request) => {
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError("unauthenticated", "Sign in required to confirm 2FA.");
      }

      const code = String(request.data?.code || "").replace(/\D/g, "").slice(0, 6);
      if (code.length !== 6) {
        throw new HttpsError("invalid-argument", "Please enter a valid 6-digit code.");
      }

      const totpDocRef = db
        .collection("users")
        .doc(uid)
        .collection("private_security")
        .doc("totp");
      const totpSnap = await totpDocRef.get();
      if (!totpSnap.exists || !totpSnap.data()?.encryptedSecret) {
        throw new HttpsError(
          "failed-precondition",
          "No active 2FA setup session found. Please restart setup.",
        );
      }

      const totpData = totpSnap.data() || {};
      const nowMs = Date.now();
      if (totpData.lockedUntil && Number(totpData.lockedUntil) > nowMs) {
        const waitMins = Math.max(1, Math.ceil((Number(totpData.lockedUntil) - nowMs) / 60000));
        throw new HttpsError(
          "resource-exhausted",
          `Too many failed verification attempts. Try again in ${waitMins} minute(s).`,
        );
      }

      const secretBase32 = decryptSecret(totpData.encryptedSecret, getTotpEncryptionKey());
      const check = verifyTotpCode({
        secretBase32,
        token: code,
        window: 1,
        lastUsedStep: totpData.lastUsedStep ?? null,
      });

      if (!check.valid) {
        const nextAttempts = Number(totpData.attempts || 0) + 1;
        const shouldLock = nextAttempts >= TOTP_MAX_ATTEMPTS;
        await totpDocRef.update({
          attempts: nextAttempts,
          lockedUntil: shouldLock ? nowMs + TOTP_LOCKOUT_MS : null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        throw new HttpsError(
          "invalid-argument",
          check.replayed
            ? "This code was already used. Wait for the next 30-second code."
            : "Incorrect or expired 6-digit code. Check your authenticator app and try again.",
        );
      }

      const { plainCodes, hashedCodes } = generateRecoveryCodes(8, getTotpEncryptionKey());
      const authTime = Number(request.auth?.token?.auth_time || Math.floor(nowMs / 1000));

      await Promise.all([
        totpDocRef.update({
          status: "enabled",
          attempts: 0,
          lockedUntil: null,
          lastUsedStep: check.matchedStep,
          recoveryCodes: hashedCodes,
          lastVerifiedAuthTime: authTime,
          enabledAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }),
        db.collection("users").doc(uid).set(
          {
            twoFactorEnabled: true,
            twoFactor: true,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        ),
        db.collection("users").doc(uid).collection("preferences").doc(uid).set(
          { twoFactor: true },
          { merge: true },
        ),
      ]);

      await notifyUserSafe({
        uid,
        title: "Two-Factor Authentication Enabled",
        message: "Authenticator 2FA is now protecting your PayWaka account.",
        type: "alert",
        category: "security",
        details: "Authenticator app verified",
        link: "/settings",
      });

      return {
        status: "enrolled",
        recoveryCodes: plainCodes,
        verifiedAuthTime: authTime,
      };
    },
  );

  const verifyTotpLoginCode = onCall(
    { cors: true, secrets: TOTP_SECRETS },
    async (request) => {
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError("unauthenticated", "Authentication required.");
      }

      const rawCode = String(request.data?.code || "").trim();
      if (!rawCode) {
        throw new HttpsError(
          "invalid-argument",
          "Please enter your 6-digit authenticator code or a recovery code.",
        );
      }

      const totpDocRef = db
        .collection("users")
        .doc(uid)
        .collection("private_security")
        .doc("totp");
      const totpSnap = await totpDocRef.get();
      if (!totpSnap.exists || totpSnap.data()?.status !== "enabled") {
        throw new HttpsError("failed-precondition", "2FA is not active on this account.");
      }

      const totpData = totpSnap.data() || {};
      const nowMs = Date.now();
      if (totpData.lockedUntil && Number(totpData.lockedUntil) > nowMs) {
        const waitMins = Math.max(1, Math.ceil((Number(totpData.lockedUntil) - nowMs) / 60000));
        throw new HttpsError(
          "resource-exhausted",
          `Too many failed attempts. Please wait ${waitMins} minute(s) before trying again.`,
        );
      }

      const secretBase32 = decryptSecret(totpData.encryptedSecret, getTotpEncryptionKey());
      const digitsOnly = rawCode.replace(/\D/g, "");
      let valid = false;
      let usedRecoveryCode = false;
      let nextStep = totpData.lastUsedStep ?? null;
      let nextRecoveryCodes = totpData.recoveryCodes || [];

      if (/^\d{6}$/.test(rawCode) || (digitsOnly.length === 6 && !/[a-zA-Z]/.test(rawCode))) {
        const check = verifyTotpCode({
          secretBase32,
          token: digitsOnly,
          window: 1,
          lastUsedStep: totpData.lastUsedStep ?? null,
        });
        if (check.valid) {
          valid = true;
          nextStep = check.matchedStep;
        } else if (check.replayed) {
          throw new HttpsError(
            "invalid-argument",
            "This authenticator code was already used. Wait for the next code.",
          );
        }
      } else {
        const recCheck = consumeRecoveryCode(
          rawCode,
          totpData.recoveryCodes || [],
          getTotpEncryptionKey(),
        );
        if (recCheck.valid) {
          valid = true;
          usedRecoveryCode = true;
          nextRecoveryCodes = recCheck.updatedCodes;
        }
      }

      if (!valid) {
        const nextAttempts = Number(totpData.attempts || 0) + 1;
        const shouldLock = nextAttempts >= TOTP_MAX_ATTEMPTS;
        await totpDocRef.update({
          attempts: nextAttempts,
          lockedUntil: shouldLock ? nowMs + TOTP_LOCKOUT_MS : null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        throw new HttpsError(
          "invalid-argument",
          "Incorrect verification code. Check your authenticator app and try again.",
        );
      }

      const authTime = Number(request.auth?.token?.auth_time || Math.floor(nowMs / 1000));
      await totpDocRef.update({
        attempts: 0,
        lockedUntil: null,
        lastUsedStep: nextStep,
        recoveryCodes: nextRecoveryCodes,
        lastVerifiedAuthTime: authTime,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      const remainingRecoveryCodes = Array.isArray(nextRecoveryCodes)
        ? nextRecoveryCodes.filter((c) => !c?.used).length
        : 0;

      return {
        verified: true,
        usedRecoveryCode,
        remainingRecoveryCodes,
        verifiedAuthTime: authTime,
      };
    },
  );

  const disableTotp = onCall(
    { cors: true, secrets: TOTP_SECRETS },
    async (request) => {
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError("unauthenticated", "Sign in required to manage 2FA.");
      }

      const totpDocRef = db
        .collection("users")
        .doc(uid)
        .collection("private_security")
        .doc("totp");
      const totpSnap = await totpDocRef.get();

      const code = String(request.data?.code || "").trim();
      const authTime = Number(request.auth?.token?.auth_time || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      const recentlyReauthenticated = authTime > 0 && nowSec - authTime <= TOTP_REAUTH_WINDOW_SECONDS;

      let authorized = recentlyReauthenticated;
      if (!authorized && code && totpSnap.exists && totpSnap.data()?.encryptedSecret) {
        const totpData = totpSnap.data() || {};
        const secretBase32 = decryptSecret(totpData.encryptedSecret, getTotpEncryptionKey());
        const digitsOnly = code.replace(/\D/g, "");
        if (digitsOnly.length === 6 && !/[a-zA-Z]/.test(code)) {
          authorized = verifyTotpCode({ secretBase32, token: digitsOnly, window: 1 }).valid;
        } else {
          authorized = consumeRecoveryCode(
            code,
            totpData.recoveryCodes || [],
            getTotpEncryptionKey(),
          ).valid;
        }
        if (!authorized) {
          throw new HttpsError("invalid-argument", "Incorrect authenticator code.");
        }
      }

      if (!authorized) {
        throw new HttpsError(
          "failed-precondition",
          "REAUTH_REQUIRED: Please enter your current 6-digit authenticator code or confirm your password to disable 2FA.",
        );
      }

      await Promise.all([
        totpDocRef.delete().catch(() => { }),
        db.collection("users").doc(uid).set(
          {
            twoFactorEnabled: false,
            twoFactor: false,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        ),
        db.collection("users").doc(uid).collection("preferences").doc(uid).set(
          { twoFactor: false },
          { merge: true },
        ),
      ]);

      await notifyUserSafe({
        uid,
        title: "Two-Factor Authentication Disabled",
        message: "Authenticator 2FA was turned off on your PayWaka account. Re-enable it anytime in Settings.",
        type: "alert",
        category: "security",
        details: "Authenticator removed",
        link: "/settings",
      });

      return { status: "disabled" };
    },
  );

  return {
    initTotpSetup,
    confirmTotpEnrollment,
    verifyTotpLoginCode,
    disableTotp,
  };
}
