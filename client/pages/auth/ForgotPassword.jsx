import React, { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import Navbar from "@/components/Navbar";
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
import { useNetworkStatus } from "@/components/NetworkStatusProvider";
import {
  isNetworkError,
  isValidEmail,
  mapAuthActionError,
  maskEmail,
} from "@/lib/authRecovery";
import { toast } from "sonner";

export default function ForgotPassword() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { requestPasswordResetEmail } = useCloudfunc();
  const { isOnline, reportNetworkError, checkConnectivity } = useNetworkStatus();

  const portal =
    (searchParams.get("portal") || location.state?.portal || "customer")
      .toLowerCase() === "merchant"
      ? "merchant"
      : "customer";

  const initialEmail =
    location.state?.email || searchParams.get("email") || "";

  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState("request"); // "request" | "sent"
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [cooldown, setCooldown] = useState(0);

  const loginPath = portal === "merchant" ? "/merchant/login" : "/auth/login";

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const sendRecoveryRequest = async (targetEmail) => {
    const cleanEmail = String(targetEmail || "").trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }

    if (!isOnline) {
      setErrorMsg("You're currently offline. Connect to the internet to send a recovery email.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");

    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com";
      const res = await requestPasswordResetEmail({
        email: cleanEmail,
        portal,
        origin,
      });
      setSubmittedEmail(cleanEmail);
      setStep("sent");
      setCooldown(Number(res?.cooldownSeconds || 60));
      toast.success("If an account exists for that email, a recovery link has been sent.");
    } catch (err) {
      if (isNetworkError(err)) {
        await reportNetworkError();
      }
      const mapped = mapAuthActionError(err);
      setErrorMsg(mapped.message);
      toast.error(mapped.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await sendRecoveryRequest(email);
  };

  const handleResend = async () => {
    if (cooldown > 0 || isSubmitting) return;
    await sendRecoveryRequest(submittedEmail || email);
  };

  return (
    <div className="min-h-screen pw-app-canvas flex items-center justify-center pt-20 pb-8 px-4">
      <Navbar />

      <div className="w-full max-w-md">
        <div className="pw-glass-hero overflow-hidden shadow-2xl">
          <ReceiptStrip />

          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <ReceiptWordmark
                subtitle={portal === "merchant" ? "MERCHANT RECOVERY" : "ACCOUNT RECOVERY"}
              />
              <ReceiptStatusPill
                status={step === "sent" ? "success" : "pending"}
                label={step === "sent" ? "LINK SENT" : "VERIFICATION"}
              />
            </div>

            {!isOnline && (
              <div className="pw-panel border-destructive/30 bg-destructive/10 p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <WifiOff className="h-4 w-4 text-destructive shrink-0" />
                  <span className="text-xs font-semibold text-destructive truncate">
                    Offline — internet required to send recovery link
                  </span>
                </div>
                <button
                  type="button"
                  onClick={checkConnectivity}
                  className="text-xs font-bold text-foreground underline shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            {step === "request" ? (
              <>
                <div className="text-center space-y-2 pt-1">
                  <div className="pw-tile mx-auto h-12 w-12 rounded-pill">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <h1 className="pw-page-title text-foreground">
                    Forgot Password?
                  </h1>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    Enter your registered email address and we&apos;ll send you an on-brand PayWaka recovery link.
                  </p>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-panel bg-destructive/10 border border-destructive/25 px-3.5 py-3 text-xs font-semibold text-destructive"
                  >
                    {errorMsg}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="recovery-email" className="pw-label block">
                      Email Address
                    </Label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 pointer-events-none" />
                      <Input
                        id="recovery-email"
                        type="email"
                        autoComplete="email"
                        autoFocus
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (errorMsg) setErrorMsg("");
                        }}
                        placeholder="you@example.com"
                        className="pl-10"
                        disabled={isSubmitting}
                        required
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    className="w-full h-11 rounded-pill font-bold"
                    disabled={isSubmitting || !email.trim()}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Sending Recovery Link...</span>
                      </>
                    ) : (
                      <>
                        <span>Send Recovery Link</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>
                </form>

                <div className="pw-panel p-3.5 flex items-start gap-2.5 text-xs text-muted-foreground">
                  <ShieldCheck className="h-4 w-4 text-brand-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    Recovery links expire after 60 minutes and open directly inside PayWaka. Your 4-digit Transaction PIN and 2FA settings remain protected.
                  </p>
                </div>

                <div className="text-center pt-1">
                  <Link
                    to={loginPath}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-brand-400 hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>
                      Back to {portal === "merchant" ? "Merchant Sign-In" : "Sign In"}
                    </span>
                  </Link>
                </div>
              </>
            ) : (
              <div className="space-y-5 text-center">
                <ReceiptAnimatedCheck />

                <div className="space-y-1.5">
                  <h1 className="pw-page-title text-foreground">
                    Check Your Inbox
                  </h1>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    If an account exists for{" "}
                    <span className="font-bold text-foreground">
                      {maskEmail(submittedEmail)}
                    </span>
                    , we&apos;ve sent a secure PayWaka password reset email.
                  </p>
                </div>

                <ReceiptRows>
                  <ReceiptRow
                    label="Destination"
                    value={maskEmail(submittedEmail)}
                    code
                  />
                  <ReceiptRow
                    label="Portal"
                    value={portal === "merchant" ? "Merchant Terminal" : "Customer App"}
                  />
                  <ReceiptRow
                    label="Expires In"
                    value="60 Minutes"
                    accent
                  />
                </ReceiptRows>

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-panel bg-destructive/10 border border-destructive/25 px-3.5 py-2.5 text-xs font-semibold text-destructive"
                  >
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleResend}
                    disabled={cooldown > 0 || isSubmitting}
                    className="w-full h-11 rounded-pill font-bold"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Resending...</span>
                      </>
                    ) : cooldown > 0 ? (
                      <>
                        <Clock className="h-4 w-4 text-muted-foreground" />
                        <span>Resend available in {cooldown}s</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-4 w-4" />
                        <span>Resend Recovery Email</span>
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setStep("request");
                      setErrorMsg("");
                    }}
                    className="w-full text-xs text-muted-foreground hover:text-foreground"
                  >
                    Try a different email address
                  </Button>
                </div>

                <p className="text-[11px] text-muted-foreground">
                  Don&apos;t see it? Check your spam or promotions folder, or wait a minute before resending.
                </p>

                <div className="pt-2 border-t border-border/70">
                  <Link
                    to={loginPath}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-brand-400 hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>
                      Return to {portal === "merchant" ? "Merchant Sign-In" : "Sign In"}
                    </span>
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
