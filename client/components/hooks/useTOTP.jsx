import { useState, useCallback } from "react";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { toast } from "sonner";
import { auth, functions } from "../../firebaseConfig";
import { markTotpVerified, clearTotpSession } from "@/lib/totpSession";
import { useAuth } from "../AuthProvider";

const initTotpSetupCall = httpsCallable(functions, "initTotpSetup");
const confirmTotpEnrollmentCall = httpsCallable(functions, "confirmTotpEnrollment");
const disableTotpCall = httpsCallable(functions, "disableTotp");

function getMfaReadableError(err, action = "configure") {
  const code = String(err?.code || "").replace("functions/", "").replace("auth/", "");
  const rawMsg = String(err?.message || "");
  const cleanMsg = rawMsg.replace(/^FirebaseError:\s*/i, "").trim();

  if (
    rawMsg.includes("REAUTH_REQUIRED") ||
    code === "requires-recent-login" ||
    code === "user-token-expired" ||
    rawMsg.includes("CREDENTIAL_TOO_OLD_LOGIN_AGAIN")
  ) {
    return {
      needsReauth: true,
      needsEmailVerification: false,
      message: `For your security, please confirm your password (or Google sign-in) to ${action} 2FA.`,
    };
  }

  if (code === "unverified-email" || rawMsg.toLowerCase().includes("verify your email")) {
    return {
      needsReauth: false,
      needsEmailVerification: true,
      message: "Please verify your email address before enabling 2FA.",
    };
  }

  if (code === "too-many-requests" || code === "resource-exhausted") {
    return {
      needsReauth: false,
      needsEmailVerification: false,
      message: cleanMsg || "Too many attempts. Please wait a few minutes and try again.",
    };
  }

  if (code === "network-request-failed" || code === "unavailable") {
    return {
      needsReauth: false,
      needsEmailVerification: false,
      message: "Network error. Check your internet connection and try again.",
    };
  }

  if (cleanMsg && !cleanMsg.startsWith("internal")) {
    return {
      needsReauth: false,
      needsEmailVerification: false,
      message: cleanMsg.replace(/^REAUTH_REQUIRED:\s*/i, ""),
    };
  }

  return {
    needsReauth: false,
    needsEmailVerification: false,
    message: code
      ? `Unable to ${action} 2FA (${code}). Please try again.`
      : `Unable to ${action} 2FA. Please try again.`,
  };
}

/**
 * useTOTP — manages Server-Side RFC 6238 TOTP 2FA lifecycle (works in Emulator & Production):
 *   idle -> generating -> ready (QR shown) -> verifying -> enrolled (recovery codes shown)
 *   Also handles inline re-authentication, email verification, and disabling 2FA.
 */
export const useTOTP = (user) => {
  const { setTotpEnrollmentInProgress, markSessionTotpVerified } = useAuth();
  const [phase, setPhase] = useState("idle"); // idle | generating | ready | verifying | enrolled | reauth | unenrolling | error
  const [qrUri, setQrUri] = useState(null);
  const [manualKey, setManualKey] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [error, setError] = useState(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [pendingAction, setPendingAction] = useState(null); // "enroll" | "unenroll"

  const clearError = useCallback(() => setError(null), []);
  const getActiveUser = useCallback(() => auth.currentUser || user || null, [user]);

  // ─── Phase 1: Generate secret + QR on server ─────────────────────────────
  const startEnrollment = useCallback(async () => {
    const activeUser = getActiveUser();
    if (!activeUser) {
      setError("You must be signed in to enable 2FA.");
      setPhase("error");
      return false;
    }

    setPhase("generating");
    setError(null);
    setNeedsReauth(false);
    setNeedsEmailVerification(false);
    setRecoveryCodes([]);
    setPendingAction("enroll");

    try {
      await activeUser.reload();
      const freshUser = auth.currentUser || activeUser;

      if (!freshUser.emailVerified) {
        setNeedsEmailVerification(true);
        setError("Please verify your email address before enabling 2FA.");
        setPhase("error");
        return false;
      }

      const res = await initTotpSetupCall();
      const data = res?.data || {};
      if (!data.otpauthUri || !data.manualKey) {
        throw new Error("Server returned an incomplete authenticator setup response.");
      }

      setQrUri(data.otpauthUri);
      setManualKey(data.manualKey);
      setPhase("ready");
      return true;
    } catch (err) {
      console.error("[PayWaka 2FA] startEnrollment error:", err?.code, err?.message, err);
      const mapped = getMfaReadableError(err, "enable");
      setNeedsReauth(mapped.needsReauth);
      setNeedsEmailVerification(mapped.needsEmailVerification);
      setError(mapped.message);
      setPhase(mapped.needsReauth ? "reauth" : "error");
      toast.error(mapped.message);
      return false;
    }
  }, [getActiveUser]);

  // ─── Phase 2: Verify 6-digit code + finalize enrollment ──────────────────
  const verifyAndEnroll = useCallback(
    async (otpCode) => {
      const cleanedCode = String(otpCode || "").replace(/\D/g, "").slice(0, 6);
      const freshUser = getActiveUser();
      if (cleanedCode.length !== 6 || !freshUser) return false;

      setPhase("verifying");
      setError(null);
      setTotpEnrollmentInProgress?.(true);

      try {
        const res = await confirmTotpEnrollmentCall({ code: cleanedCode });
        const data = res?.data || {};
        setRecoveryCodes(Array.isArray(data.recoveryCodes) ? data.recoveryCodes : []);
        markTotpVerified(freshUser.uid, data.verifiedAuthTime ?? null, true);
        markSessionTotpVerified?.(freshUser.uid, data.verifiedAuthTime ?? null, true);
        setPhase("enrolled");
        setTotpEnrollmentInProgress?.(false);
        return true;
      } catch (err) {
        setTotpEnrollmentInProgress?.(false);
        console.error("[PayWaka 2FA] verifyAndEnroll error:", err?.code, err?.message, err);
        const mapped = getMfaReadableError(err, "verify");
        setError(mapped.message);
        setPhase(mapped.needsReauth ? "reauth" : "ready");
        return false;
      }
    },
    [getActiveUser, markSessionTotpVerified, setTotpEnrollmentInProgress],
  );

  // ─── Unenroll / Disable ──────────────────────────────────────────────────
  const unenroll = useCallback(
    async (verificationCode = "") => {
      const activeUser = getActiveUser();
      if (!activeUser) {
        setError("You must be signed in to manage 2FA.");
        return false;
      }

      setPhase("unenrolling");
      setError(null);
      setNeedsReauth(false);
      setPendingAction("unenroll");

      try {
        await disableTotpCall({ code: String(verificationCode || "").trim() });
        clearTotpSession();
        toast.success("2FA has been disabled on your account.");
        setPhase("idle");
        setQrUri(null);
        setManualKey(null);
        setRecoveryCodes([]);
        setPendingAction(null);
        return true;
      } catch (err) {
        console.error("[PayWaka 2FA] unenroll error:", err?.code, err?.message, err);
        const mapped = getMfaReadableError(err, "disable");
        setNeedsReauth(mapped.needsReauth);
        setError(mapped.message);
        if (!mapped.needsReauth) {
          toast.error(mapped.message);
        }
        setPhase(mapped.needsReauth ? "reauth" : "idle");
        return false;
      }
    },
    [getActiveUser],
  );

  // ─── Inline Re-authentication (prevents forced sign-out) ─────────────────
  const reauthenticateAndRetry = useCallback(
    async ({ password = "" } = {}) => {
      const freshUser = getActiveUser();
      if (!freshUser) {
        setError("Session not found. Please sign in again.");
        setPhase("error");
        return false;
      }

      setError(null);
      setPhase("generating");

      try {
        const usesGoogle = freshUser.providerData?.some(
          (p) => p.providerId === "google.com",
        );
        const usesPassword = freshUser.providerData?.some(
          (p) => p.providerId === "password",
        );

        if (usesPassword && freshUser.email) {
          if (!password) {
            setNeedsReauth(true);
            setPhase("reauth");
            setError("Please enter your current account password to continue.");
            return false;
          }
          const credential = EmailAuthProvider.credential(freshUser.email, password);
          await reauthenticateWithCredential(freshUser, credential);
        } else if (usesGoogle) {
          await reauthenticateWithPopup(freshUser, new GoogleAuthProvider());
        } else {
          setError("Please sign out and sign back in to refresh your security session.");
          setPhase("error");
          return false;
        }

        // Refresh ID token so auth_time claim reflects recent re-authentication on server
        await freshUser.getIdToken(true);
        setNeedsReauth(false);
        if (pendingAction === "unenroll") {
          return await unenroll();
        }
        return await startEnrollment();
      } catch (err) {
        console.error("[PayWaka 2FA] reauth error:", err?.code, err?.message);
        const wrongPassword =
          err?.code === "auth/wrong-password" || err?.code === "auth/invalid-credential";
        setError(
          wrongPassword
            ? "Incorrect password. Please check your password and try again."
            : err?.message || "Re-authentication failed. Please try again.",
        );
        setPhase("reauth");
        return false;
      }
    },
    [getActiveUser, pendingAction, startEnrollment, unenroll],
  );

  // ─── Resend email verification link ──────────────────────────────────────
  const resendVerificationEmail = useCallback(async () => {
    const freshUser = getActiveUser();
    if (!freshUser) return false;
    try {
      await freshUser.reload().catch(() => { });
      if (freshUser.emailVerified) {
        toast.success("Your email is already verified! You can continue with 2FA setup.");
        return true;
      }
      await sendEmailVerification(freshUser);
      toast.success("Verification email sent! Check your inbox then retry.");
      return true;
    } catch (err) {
      toast.error(err?.message || "Failed to send verification email.");
      return false;
    }
  }, [getActiveUser]);

  const reset = useCallback(() => {
    setPhase("idle");
    setQrUri(null);
    setManualKey(null);
    setRecoveryCodes([]);
    setError(null);
    setNeedsReauth(false);
    setNeedsEmailVerification(false);
    setPendingAction(null);
  }, []);

  const currentAuthUser = getActiveUser();
  const isEnrolled = Boolean(
    user?.twoFactorEnabled ||
    user?.twoFactor ||
    (currentAuthUser?.multiFactor?.enrolledFactors?.length || 0) > 0,
  );

  return {
    phase,
    qrUri,
    manualKey,
    recoveryCodes,
    error,
    needsReauth,
    needsEmailVerification,
    isEnrolled,
    startEnrollment,
    verifyAndEnroll,
    unenroll,
    reauthenticateAndRetry,
    resendVerificationEmail,
    reset,
    clearError,
  };
};
