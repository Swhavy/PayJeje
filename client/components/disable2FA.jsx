import { useState } from "react";
import ModalPortal from "@/components/ui/ModalPortal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTOTP } from "./hooks/useTOTP";
import { ShieldOff, Loader2, X, Lock } from "lucide-react";
import { auth } from "@/firebaseConfig";

const Disable2FA = ({ user, onSuccess, onError, isOpen, isClose }) => {
  const { unenroll, reauthenticateAndRetry, error, phase } = useTOTP(user);
  const [status, setStatus] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [otpInput, setOtpInput] = useState("");

  const activeAuthUser = auth.currentUser || user;
  const usesPasswordProvider = activeAuthUser?.providerData?.some(
    (p) => p.providerId === "password",
  );
  const usesGoogleOnly =
    !usesPasswordProvider &&
    activeAuthUser?.providerData?.some((p) => p.providerId === "google.com");

  const handleDisable = async () => {
    const success = await unenroll(otpInput);

    if (success) {
      setOtpInput("");
      onSuccess?.();
      setStatus(true);
      setTimeout(() => isClose(true), 1200);
    } else {
      setStatus(false);
    }
  };

  const handleReauthSubmit = async (e) => {
    e?.preventDefault?.();
    const success = await reauthenticateAndRetry({ password: reauthPassword });
    if (success) {
      setReauthPassword("");
      onSuccess?.();
      setStatus(true);
      setTimeout(() => isClose(true), 1200);
    } else {
      onError?.();
    }
  };

  return (
    <ModalPortal
      isOpen={Boolean(isOpen)}
      onClose={() => isClose(status)}
      maxWidthClass="max-w-sm"
      ariaLabel="Disable Two-Factor Authentication"
    >
      <div className="relative text-center space-y-4">
        <button
          type="button"
          onClick={() => isClose(status)}
          aria-label="Close modal"
          className="pw-tap pw-pressable absolute -top-2 -right-2 inline-flex items-center justify-center rounded-panel text-muted-foreground hover:text-foreground hover:bg-muted"
        >
          <X className="w-5 h-5" />
        </button>

        {phase === "reauth" ? (
          <form onSubmit={handleReauthSubmit} className="space-y-4">
            <div className="mx-auto w-12 h-12 pw-tile-gold rounded-pill flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-section-title text-foreground">
                Confirm Your Identity
              </h3>
              <p className="text-sm text-muted-foreground">
                {error || "Please re-authenticate to disable 2FA."}
              </p>
            </div>
            {!usesGoogleOnly && (
              <Input
                type="password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Enter your current password"
                autoFocus
                required
              />
            )}
            <div className="flex gap-3 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => isClose(false)}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={!usesGoogleOnly && !reauthPassword}
                className="flex-1"
              >
                {usesGoogleOnly ? "Verify & Disable" : "Disable 2FA"}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="mx-auto w-12 h-12 bg-destructive/10 border border-destructive/25 rounded-pill flex items-center justify-center text-destructive">
              <ShieldOff className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-section-title text-foreground">
                Disable Two-Factor Authentication?
              </h3>
              <p className="text-sm text-muted-foreground">
                Enter your 6-digit authenticator code (or leave blank to verify password) to turn off 2FA.
              </p>
            </div>

            <Input
              type="text"
              inputMode="numeric"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="6-digit code (optional if recent sign-in)"
              maxLength={6}
              className="text-center tracking-widest pw-num h-11"
            />

            {error && (
              <div className="bg-destructive/10 border border-destructive/25 rounded-panel px-4 py-3">
                <p className="text-destructive text-caption font-medium">{error}</p>
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => isClose(false)}
                disabled={phase === "unenrolling"}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleDisable}
                disabled={phase === "unenrolling"}
                className="flex-1"
              >
                {phase === "unenrolling" ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Disabling...</span>
                  </>
                ) : (
                  "Yes, Disable"
                )}
              </Button>
            </div>
          </>
        )}
      </div>
    </ModalPortal>
  );
};

export default Disable2FA;
