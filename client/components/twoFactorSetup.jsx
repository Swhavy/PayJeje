import { useState, useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { useTOTP } from "./hooks/useTOTP";
import {
  X,
  Loader2,
  CheckCircle,
  AlertCircle,
  ShieldCheck,
  Copy,
  Check,
  Lock,
  MailCheck,
} from "lucide-react";
import ModalPortal from "@/components/ui/ModalPortal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copyToClipboard } from "@/lib/clipboard";
import { toast } from "sonner";
import { auth } from "@/firebaseConfig";

export default function TwoFactorSetupModal({
  isOpen,
  user,
  onClose,
  onEnrolled,
  onCancelled,
  onUnenrolled,
  onEnrollmentFailed,
  onError,
}) {
  const [otpInput, setOtpInput] = useState("");
  const [showManualKey, setShowManualKey] = useState(false);
  const [keyCopied, setKeyCopied] = useState(false);
  const [codesCopied, setCodesCopied] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const inputRef = useRef(null);

  const {
    phase,
    qrUri,
    manualKey,
    recoveryCodes,
    error,
    isEnrolled,
    needsEmailVerification,
    startEnrollment,
    verifyAndEnroll,
    unenroll,
    reauthenticateAndRetry,
    resendVerificationEmail,
    reset,
    clearError,
  } = useTOTP(user);

  const activeAuthUser = auth.currentUser || user;
  const usesPasswordProvider = activeAuthUser?.providerData?.some(
    (p) => p.providerId === "password",
  );
  const usesGoogleOnly =
    !usesPasswordProvider &&
    activeAuthUser?.providerData?.some((p) => p.providerId === "google.com");

  const handleVerify = async () => {
    if (otpInput.length !== 6) return;
    const success = await verifyAndEnroll(otpInput);
    if (success) {
      setOtpInput("");
      onEnrolled?.();
    } else {
      onEnrollmentFailed?.();
    }
  };

  const handleUnenroll = async () => {
    const success = await unenroll();
    success ? onUnenrolled?.() : onError?.();
  };

  const handleCopyManualKey = async () => {
    if (!manualKey) return;
    const { ok } = await copyToClipboard(manualKey);
    if (ok) {
      setKeyCopied(true);
      toast.success("Setup key copied to clipboard");
      setTimeout(() => setKeyCopied(false), 1800);
    } else {
      toast.error("Unable to copy setup key");
    }
  };

  const handleReauthSubmit = async (e) => {
    e?.preventDefault?.();
    const ok = await reauthenticateAndRetry({ password: reauthPassword });
    if (ok) {
      setReauthPassword("");
    }
  };

  const handleOtpChange = (e) => {
    const val = e.target.value.replace(/\D/g, "").slice(0, 6);
    setOtpInput(val);
    clearError();
  };

  const handleClose = () => {
    const didNotComplete = phase !== "enrolled";
    if (didNotComplete) {
      onCancelled?.();
    }
    setReauthPassword("");
    setOtpInput("");
    reset();
    onClose();
  };

  return (
    <ModalPortal
      isOpen={Boolean(isOpen)}
      onClose={handleClose}
      maxWidthClass="max-w-md"
      ariaLabel="Two-Factor Authentication Setup"
    >
      <div className="relative">
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close modal"
          className="pw-tap pw-pressable absolute -top-2 -right-2 inline-flex items-center justify-center rounded-panel text-muted-foreground hover:text-foreground hover:bg-muted"
        >
          <X className="w-5 h-5" />
        </button>

        {phase === "enrolled" ? (
          <div className="text-center space-y-4">
            <div className="pw-tile mx-auto w-14 h-14 rounded-pill">
              <CheckCircle className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-section-title text-foreground">2FA Enabled</h3>
              <p className="text-sm text-muted-foreground">
                Your account is protected. You&apos;ll need your authenticator code when signing in.
              </p>
            </div>
            {Array.isArray(recoveryCodes) && recoveryCodes.length > 0 && (
              <div className="pw-panel p-3.5 text-left space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="pw-label">ONE-TIME RECOVERY CODES</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const { ok } = await copyToClipboard(recoveryCodes.join("\n"));
                      if (ok) {
                        setCodesCopied(true);
                        toast.success("Recovery codes copied!");
                        setTimeout(() => setCodesCopied(false), 2000);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline px-2 py-1"
                  >
                    {codesCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{codesCopied ? "Copied" : "Copy all"}</span>
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Save these backup codes securely. Each code works once if you lose access to your authenticator app.
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {recoveryCodes.map((code) => (
                    <code
                      key={code}
                      className="pw-num text-xs text-center py-1.5 px-2 rounded-lg bg-background/70 border border-border text-foreground font-semibold"
                    >
                      {code}
                    </code>
                  ))}
                </div>
              </div>
            )}
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                reset();
                onClose();
              }}
            >
              Done
            </Button>
          </div>
        ) : isEnrolled && phase === "idle" ? (
          <div className="text-center space-y-4">
            <div className="pw-tile mx-auto w-12 h-12 rounded-pill">
              <CheckCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-section-title text-foreground">
                Two-Factor Authentication
              </h2>
              <p className="text-sm text-muted-foreground">
                Your account is protected with an authenticator app.
              </p>
            </div>
            {error && (
              <div className="bg-destructive/10 border border-destructive/25 rounded-panel p-3">
                <p className="text-destructive text-caption">{error}</p>
              </div>
            )}
            <Button
              type="button"
              variant="destructive"
              onClick={handleUnenroll}
              className="w-full"
            >
              Disable 2FA
            </Button>
          </div>
        ) : phase === "idle" ? (
          <div className="text-center space-y-4">
            <div className="pw-tile mx-auto w-12 h-12 rounded-pill">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-section-title text-foreground">
                Enable Two-Factor Authentication
              </h2>
              <p className="text-sm text-muted-foreground">
                Add an extra layer of security using Google Authenticator or Authy.
              </p>
            </div>
            <Button type="button" onClick={startEnrollment} className="w-full">
              Enable Two-Factor Authentication
            </Button>
          </div>
        ) : phase === "generating" ? (
          <div className="py-8 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 text-brand-400 animate-spin" />
            <p className="text-sm text-muted-foreground">Setting up your 2FA...</p>
          </div>
        ) : phase === "reauth" ? (
          <form onSubmit={handleReauthSubmit} className="space-y-4">
            <div className="text-center space-y-1.5">
              <div className="pw-tile-gold mx-auto w-12 h-12 rounded-pill">
                <Lock className="w-5 h-5" />
              </div>
              <h3 className="text-section-title text-foreground pt-1">
                Confirm Your Identity
              </h3>
              <p className="text-sm text-muted-foreground">
                {error ||
                  "For your security, please re-authenticate before configuring 2FA."}
              </p>
            </div>

            {!usesGoogleOnly ? (
              <div className="space-y-1.5">
                <Input
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Enter your current password"
                  autoFocus
                  required
                />
              </div>
            ) : null}

            <div className="flex gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!usesGoogleOnly && !reauthPassword}
                className="flex-1"
              >
                {usesGoogleOnly ? "Verify with Google" : "Continue"}
              </Button>
            </div>
          </form>
        ) : phase === "ready" || phase === "verifying" ? (
          <div className="space-y-4">
            <h3 className="text-section-title text-foreground text-center pr-6">
              Scan with Authenticator App
            </h3>

            <div className="flex justify-center p-4 pw-panel">
              <div className="p-2 bg-white rounded-panel">
                <QRCodeCanvas
                  value={qrUri}
                  size={160}
                  bgColor="#ffffff"
                  fgColor="#111111"
                />
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowManualKey((p) => !p)}
              className="w-full"
            >
              {showManualKey ? "Hide manual key" : "Can't scan? Enter key manually"}
            </Button>

            {showManualKey && (
              <div className="pw-panel p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="pw-label block">MANUAL ENTRY KEY</span>
                  <button
                    type="button"
                    onClick={handleCopyManualKey}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline min-h-8 px-2"
                  >
                    {keyCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy key</span>
                      </>
                    )}
                  </button>
                </div>
                <code className="text-brand-400 pw-num text-sm break-all block">
                  {manualKey}
                </code>
              </div>
            )}

            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-caption text-muted-foreground text-center">
                Enter the 6-digit code from your authenticator app
              </p>
              <Input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                placeholder="000000"
                value={otpInput}
                onChange={handleOtpChange}
                maxLength={6}
                autoFocus
                className="text-center text-2xl tracking-widest pw-num h-12"
              />
            </div>

            {error && (
              <div className="bg-destructive/10 border border-destructive/25 rounded-panel p-3">
                <p className="text-destructive text-caption">{error}</p>
              </div>
            )}

            <div className="flex gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                disabled={phase === "verifying"}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleVerify}
                disabled={otpInput.length !== 6 || phase === "verifying"}
                className="flex-1"
              >
                {phase === "verifying" ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  "Confirm & Enable"
                )}
              </Button>
            </div>
          </div>
        ) : phase === "error" ? (
          <div className="text-center space-y-4">
            <div className="mx-auto w-14 h-14 bg-destructive/10 border border-destructive/25 rounded-pill flex items-center justify-center text-destructive">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-section-title text-foreground">Setup Failed</h3>
              <p className="text-sm text-muted-foreground">{error}</p>
            </div>
            {needsEmailVerification && (
              <Button
                type="button"
                variant="outline"
                onClick={resendVerificationEmail}
                className="w-full"
              >
                <MailCheck className="w-4 h-4" />
                <span>Resend Verification Email</span>
              </Button>
            )}
            <div className="flex gap-3">
              <Button type="button" variant="outline" onClick={handleClose} className="flex-1">
                Close
              </Button>
              <Button type="button" onClick={startEnrollment} className="flex-1">
                Try Again
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </ModalPortal>
  );
}
