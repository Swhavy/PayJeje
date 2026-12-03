import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  applyActionCode,
  confirmPasswordReset,
  sendEmailVerification,
  verifyPasswordResetCode,
} from "firebase/auth";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MailCheck,
  ShieldCheck,
} from "lucide-react";
import { auth } from "@/firebaseConfig";
import Navbar from "@/components/Navbar";
import PaywakaLoader from "@/components/ui/PaywakaLoader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ReceiptAnimatedCheck,
  ReceiptRow,
  ReceiptRows,
  ReceiptStatusPill,
  ReceiptStrip,
  ReceiptWordmark,
} from "@/components/receipts/ReceiptParts";
import useCloudfunc from "@/components/useCloudfunc";
import { NetworkOutageView, useNetworkStatus } from "@/components/NetworkStatusProvider";
import {
  evaluatePasswordStrength,
  isNetworkError,
  mapAuthActionError,
  parseAuthActionParams,
} from "@/lib/authRecovery";
import { clearTotpSession } from "@/lib/totpSession";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export default function ResetPassword() {
  const location = useLocation();
  const navigate = useNavigate();
  const { notifyPasswordResetCompleted, requestEmailVerification } = useCloudfunc();
  const { isOnline, checkConnectivity, reportNetworkError } = useNetworkStatus();

  const { mode, oobCode, portal, email: queryEmail } = useMemo(
    () => parseAuthActionParams(location.search),
    [location.search],
  );

  // Phases: "verifying" | "confirm_email" | "offline" | "invalid_code" | "ready" | "completed" | "email_verified"
  const [phase, setPhase] = useState("verifying");
  const [verifiedEmail, setVerifiedEmail] = useState(queryEmail || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingEmail, setConfirmingEmail] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [errorInfo, setErrorInfo] = useState(null);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const loginPath = portal === "merchant" ? "/merchant/login" : "/auth/login";
  const forgotPath = `/auth/forgot-password?portal=${encodeURIComponent(portal)}${verifiedEmail ? `&email=${encodeURIComponent(verifiedEmail)}` : ""
    }`;

  const strength = useMemo(
    () => evaluatePasswordStrength(newPassword),
    [newPassword],
  );
  const passwordsMatch =
    Boolean(newPassword) && newPassword === confirmPassword;

  const verifyCode = useCallback(async () => {
    if (!oobCode) {
      setErrorInfo(
        mode === "verifyEmail"
          ? {
            title: "Missing Verification Code",
            message:
              "This email verification link is incomplete. Please request a fresh verification email.",
            canRequestNewLink: true,
          }
          : {
            title: "Missing Recovery Code",
            message:
              "This password reset link is incomplete. Please request a fresh recovery link from PayWaka.",
            canRequestNewLink: true,
          },
      );
      setPhase("invalid_code");
      return;
    }

    if (!isOnline) {
      setPhase("offline");
      return;
    }

    if (mode === "verifyEmail") {
      // Do NOT consume one-time oobCode on raw page load (protects against email link scanners).
      setErrorInfo(null);
      setPhase("confirm_email");
      return;
    }

    setPhase("verifying");
    setErrorInfo(null);

    try {
      const emailFromCode = await verifyPasswordResetCode(auth, oobCode);
      setVerifiedEmail(emailFromCode || queryEmail || "");
      setPhase("ready");
    } catch (err) {
      if (isNetworkError(err)) {
        await reportNetworkError();
        setPhase("offline");
        return;
      }
      const mapped = mapAuthActionError(err);
      setErrorInfo(mapped);
      setPhase("invalid_code");
    }
  }, [isOnline, mode, oobCode, queryEmail, reportNetworkError]);

  const handleConfirmEmailVerification = async () => {
    if (confirmingEmail) return;
    if (!oobCode) {
      setErrorInfo({
        title: "Missing Verification Code",
        message: "This email verification link is incomplete. Please request a fresh verification email.",
        canRequestNewLink: true,
      });
      setPhase("invalid_code");
      return;
    }
    if (!isOnline) {
      setPhase("offline");
      return;
    }

    setConfirmingEmail(true);
    setErrorInfo(null);

    try {
      await applyActionCode(auth, oobCode);
      if (auth.currentUser) {
        await auth.currentUser.reload().catch(() => { });
        await auth.currentUser.getIdToken(true).catch(() => { });
      }
      setPhase("email_verified");
      toast.success("Email verified successfully!");
    } catch (err) {
      if (isNetworkError(err)) {
        await reportNetworkError();
        setPhase("offline");
        return;
      }

      // If the link was already used or expired but the signed-in user is already verified,
      // reload the user first and treat verification as succeeded.
      if (auth.currentUser) {
        await auth.currentUser.reload().catch(() => { });
        if (auth.currentUser.emailVerified) {
          await auth.currentUser.getIdToken(true).catch(() => { });
          setPhase("email_verified");
          toast.success("Your email is already verified!");
          return;
        }
      }

      const rawCode = String(err?.code || "").replace(/^auth\//, "");
      if (rawCode === "expired-action-code") {
        setErrorInfo({
          title: "Verification Link Expired",
          message:
            "This email verification link has expired. Request a fresh verification email below to continue.",
          canRequestNewLink: true,
        });
      } else if (rawCode === "invalid-action-code") {
        setErrorInfo({
          title: "Verification Link Already Used or Invalid",
          message:
            "This verification link has already been used or is incomplete. Request a fresh verification email below.",
          canRequestNewLink: true,
        });
      } else {
        const mapped = mapAuthActionError(err);
        setErrorInfo({
          ...mapped,
          title: "Unable to Verify Email",
        });
      }
      setPhase("invalid_code");
    } finally {
      setConfirmingEmail(false);
    }
  };

  const handleResendVerificationEmail = async () => {
    if (resendingVerify || resendCooldown > 0) return;
    const currentUser = auth.currentUser;
    if (!currentUser) {
      toast.info("Please sign in first to resend your verification email.");
      navigate(loginPath);
      return;
    }
    setResendingVerify(true);
    try {
      await currentUser.reload();
      if (currentUser.emailVerified) {
        await currentUser.getIdToken(true).catch(() => { });
        setPhase("email_verified");
        toast.success("Your email is already verified!");
        return;
      }
      await requestEmailVerification({
        origin: typeof window !== "undefined" ? window.location.origin : "",
      }).catch(async () => {
        await sendEmailVerification(currentUser);
      });
      setResendCooldown(60);
      toast.success(
        `A fresh verification email has been sent to ${currentUser.email || "your inbox"}.`,
      );
    } catch (err) {
      toast.error(
        err?.message?.replace(/^FirebaseError:\s*/i, "") ||
          "Could not resend verification email right now. Please try again shortly.",
      );
    } finally {
      setResendingVerify(false);
    }
  };

  useEffect(() => {
    verifyCode();
  }, [verifyCode]);

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    if (!strength.isValid) {
      setFormError(
        "Password must be at least 8 characters and include letters and at least one number or symbol.",
      );
      return;
    }

    if (!passwordsMatch) {
      setFormError("Passwords do not match. Please re-enter both fields.");
      return;
    }

    if (!isOnline) {
      setFormError("You're offline. Reconnect to save your new password.");
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);

      // Clear stale local TOTP/auth sessions so the user authenticates cleanly
      // with their new password (and completes 2FA if enabled).
      clearTotpSession();
      await auth.signOut().catch(() => { });

      if (verifiedEmail) {
        notifyPasswordResetCompleted({ email: verifiedEmail }).catch(() => { });
      }

      setNewPassword("");
      setConfirmPassword("");
      setPhase("completed");
      toast.success("Your PayWaka password has been updated!");
    } catch (err) {
      if (isNetworkError(err)) {
        await reportNetworkError();
        setFormError("Network connection interrupted. Please check your signal and try again.");
      } else {
        const mapped = mapAuthActionError(err);
        if (mapped.canRequestNewLink) {
          setErrorInfo(mapped);
          setPhase("invalid_code");
        } else {
          setFormError(mapped.message);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const strengthBarColors = [
    "bg-destructive",
    "bg-destructive",
    "bg-warning",
    "bg-brand-400",
    "bg-brand-500",
  ];

  return (
    <div className="min-h-screen pw-app-canvas flex items-center justify-center pt-20 pb-8 px-4">
      <Navbar />

      <div className="w-full max-w-md">
        {phase === "offline" ? (
          <NetworkOutageView
            title="Connection Required"
            description="PayWaka needs an active internet connection to verify your recovery link and update your password securely."
            onRetry={async () => {
              const online = await checkConnectivity();
              if (online) verifyCode();
            }}
            secondaryActionLabel="Back to Sign In"
            onSecondaryAction={() => navigate(loginPath)}
          />
        ) : (
          <div className="pw-glass-hero overflow-hidden shadow-2xl">
            <ReceiptStrip />

            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <ReceiptWordmark
                  subtitle={
                    mode === "verifyEmail"
                      ? "EMAIL VERIFICATION"
                      : portal === "merchant"
                        ? "MERCHANT RECOVERY"
                        : "PASSWORD RESET"
                  }
                />
                <ReceiptStatusPill
                  status={
                    phase === "completed" || phase === "email_verified"
                      ? "success"
                      : phase === "invalid_code"
                        ? "failed"
                        : "pending"
                  }
                  label={
                    phase === "completed"
                      ? "UPDATED"
                      : phase === "email_verified"
                        ? "VERIFIED"
                        : phase === "confirm_email"
                          ? "CONFIRM EMAIL"
                          : phase === "invalid_code"
                            ? "INVALID LINK"
                            : mode === "verifyEmail"
                              ? "VERIFYING"
                              : "SECURE RESET"
                  }
                />
              </div>

              {phase === "verifying" && (
                <div className="py-10 flex flex-col items-center justify-center">
                  <PaywakaLoader
                    variant="inline"
                    size="md"
                    label="Verifying PayWaka security link..."
                    sublabel="Checking token validity and session protection"
                  />
                </div>
              )}

              {phase === "confirm_email" && (
                <div className="space-y-5 text-center">
                  <div className="pw-tile mx-auto h-14 w-14 rounded-pill">
                    <MailCheck className="h-7 w-7" />
                  </div>

                  <div className="space-y-1.5">
                    <h1 className="pw-page-title text-foreground">
                      Confirm Email Verification
                    </h1>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      Click the button below to finish verifying your email address for PayWaka.
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <Button
                      type="button"
                      disabled={confirmingEmail}
                      onClick={handleConfirmEmailVerification}
                      className="w-full h-11 rounded-pill font-bold"
                    >
                      {confirmingEmail ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Confirming...</span>
                        </>
                      ) : (
                        <>
                          <span>Confirm Email Verification</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </Button>
                    <Button
                      asChild
                      variant="outline"
                      className="w-full h-11 rounded-pill font-semibold"
                    >
                      <Link to={loginPath}>
                        <ArrowLeft className="h-4 w-4" />
                        <span>Back to Sign In</span>
                      </Link>
                    </Button>
                  </div>
                </div>
              )}

              {phase === "invalid_code" && (
                <div className="space-y-5 text-center">
                  <div className="mx-auto h-14 w-14 pw-tile-ruby rounded-pill">
                    <AlertCircle className="h-6 w-6" />
                  </div>

                  <div className="space-y-1.5">
                    <h1 className="pw-page-title text-foreground">
                      {errorInfo?.title || "Recovery Link Unavailable"}
                    </h1>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      {errorInfo?.message ||
                        "This password reset link is invalid or has expired."}
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    {mode === "verifyEmail" ? (
                      auth.currentUser ? (
                        <Button
                          type="button"
                          disabled={resendingVerify || resendCooldown > 0}
                          onClick={handleResendVerificationEmail}
                          className="w-full h-11 rounded-pill font-bold"
                        >
                          {resendingVerify ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Sending Verification Email...</span>
                            </>
                          ) : resendCooldown > 0 ? (
                            <span>Resend verification email ({resendCooldown}s)</span>
                          ) : (
                            <>
                              <span>Resend verification email</span>
                              <ArrowRight className="h-4 w-4" />
                            </>
                          )}
                        </Button>
                      ) : (
                        <Button asChild className="w-full h-11 rounded-pill font-bold">
                          <Link to={loginPath}>
                            <span>Sign in to resend verification email</span>
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </Button>
                      )
                    ) : (
                      <Button asChild className="w-full h-11 rounded-pill font-bold">
                        <Link to={forgotPath}>
                          <span>Request a Fresh Recovery Link</span>
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    )}
                    <Button
                      asChild
                      variant="outline"
                      className="w-full h-11 rounded-pill font-semibold"
                    >
                      <Link to={loginPath}>
                        <ArrowLeft className="h-4 w-4" />
                        <span>Back to Sign In</span>
                      </Link>
                    </Button>
                  </div>
                </div>
              )}

              {phase === "ready" && (
                <>
                  <div className="text-center space-y-2">
                    <div className="pw-tile mx-auto h-12 w-12 rounded-pill">
                      <KeyRound className="h-5 w-5" />
                    </div>
                    <h1 className="pw-page-title text-foreground">
                      Create New Password
                    </h1>
                    {verifiedEmail && (
                      <div className="inline-flex items-center gap-1.5 pw-chip-brand max-w-full">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{verifiedEmail}</span>
                      </div>
                    )}
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="rounded-panel bg-destructive/10 border border-destructive/25 px-3.5 py-3 text-xs font-semibold text-destructive"
                    >
                      {formError}
                    </div>
                  )}

                  <form onSubmit={handleResetSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="reset-new-password" className="pw-label block">
                        New Password
                      </Label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 pointer-events-none" />
                        <Input
                          id="reset-new-password"
                          type={showNewPassword ? "text" : "password"}
                          autoComplete="new-password"
                          autoFocus
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            if (formError) setFormError("");
                          }}
                          placeholder="Create a strong password"
                          className="pl-10 pr-12"
                          disabled={submitting}
                          required
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={showNewPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowNewPassword((p) => !p)}
                          className="absolute right-0 top-0 h-full px-3 text-muted-foreground hover:text-foreground"
                        >
                          {showNewPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* Strength Meter & Checklist */}
                    <div className="pw-panel p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="pw-label">Password Strength</span>
                        <span
                          className={cn(
                            "font-bold",
                            strength.score >= 3
                              ? "text-brand-400"
                              : strength.score === 2
                                ? "text-warning"
                                : "text-muted-foreground",
                          )}
                        >
                          {newPassword ? strength.label : "Enter password"}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((level) => (
                          <div
                            key={level}
                            className={cn(
                              "h-1.5 rounded-pill transition-colors",
                              newPassword && strength.score >= level
                                ? strengthBarColors[strength.score]
                                : "bg-muted",
                            )}
                          />
                        ))}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px]">
                        <div
                          className={cn(
                            "flex items-center gap-1.5",
                            strength.checks.minLength
                              ? "text-brand-400 font-semibold"
                              : "text-muted-foreground",
                          )}
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>8+ characters</span>
                        </div>
                        <div
                          className={cn(
                            "flex items-center gap-1.5",
                            strength.checks.hasLetter
                              ? "text-brand-400 font-semibold"
                              : "text-muted-foreground",
                          )}
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>Includes a letter</span>
                        </div>
                        <div
                          className={cn(
                            "flex items-center gap-1.5",
                            strength.checks.hasNumberOrSymbol
                              ? "text-brand-400 font-semibold"
                              : "text-muted-foreground",
                          )}
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>Number or symbol</span>
                        </div>
                        <div
                          className={cn(
                            "flex items-center gap-1.5",
                            passwordsMatch
                              ? "text-brand-400 font-semibold"
                              : "text-muted-foreground",
                          )}
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>Passwords match</span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="reset-confirm-password"
                        className="pw-label block"
                      >
                        Confirm New Password
                      </Label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 pointer-events-none" />
                        <Input
                          id="reset-confirm-password"
                          type={showConfirmPassword ? "text" : "password"}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (formError) setFormError("");
                          }}
                          placeholder="Re-enter your new password"
                          className="pl-10 pr-12"
                          disabled={submitting}
                          required
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={
                            showConfirmPassword
                              ? "Hide confirm password"
                              : "Show confirm password"
                          }
                          onClick={() => setShowConfirmPassword((p) => !p)}
                          className="absolute right-0 top-0 h-full px-3 text-muted-foreground hover:text-foreground"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </div>

                    <Button
                      type="submit"
                      className="w-full h-11 rounded-pill font-bold"
                      disabled={submitting || !strength.isValid || !passwordsMatch}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Updating Password...</span>
                        </>
                      ) : (
                        <>
                          <span>Save New Password</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </Button>
                  </form>
                </>
              )}

              {phase === "completed" && (
                <div className="space-y-5 text-center">
                  <ReceiptAnimatedCheck />

                  <div className="space-y-1.5">
                    <h1 className="pw-page-title text-foreground">
                      Password Updated!
                    </h1>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      Your PayWaka password has been securely reset. You can now sign in with your new password.
                    </p>
                  </div>

                  <ReceiptRows>
                    <ReceiptRow label="Account" value={verifiedEmail} code />
                    <ReceiptRow label="Status" value="Password Active" accent />
                    <ReceiptRow label="2FA & PIN" value="Protected & Preserved" />
                  </ReceiptRows>

                  <Button
                    type="button"
                    onClick={() =>
                      navigate(loginPath, {
                        replace: true,
                        state: {
                          prefillEmail: verifiedEmail,
                          passwordResetSuccess: true,
                        },
                      })
                    }
                    className="w-full h-11 rounded-pill font-bold"
                  >
                    <span>Continue to Sign In</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              )}

              {phase === "email_verified" && (
                <div className="space-y-5 text-center">
                  <div className="pw-tile mx-auto h-14 w-14 rounded-pill">
                    <MailCheck className="h-7 w-7" />
                  </div>

                  <div className="space-y-1.5">
                    <h1 className="pw-page-title text-foreground">
                      Email Verified!
                    </h1>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      Your email address has been verified. Complete your quick 11-digit BVN check next to activate your PayWaka virtual account number (required under CBN rules).
                    </p>
                  </div>

                  <Button asChild className="w-full h-11 rounded-pill font-bold">
                    <Link to={auth.currentUser ? "/auth/verify-kyc" : "/auth/login"}>
                      <span>{auth.currentUser ? "Complete BVN Verification" : "Continue to Sign In"}</span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
