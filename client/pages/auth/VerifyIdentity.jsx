import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { doc, onSnapshot } from "firebase/firestore";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  MailWarning,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/components/AuthProvider";
import useCloudfunc from "@/components/useCloudfunc";
import { auth, db } from "@/firebaseConfig";
import { getMaxAllowedDob, validateDateOfBirth } from "@/lib/ageGate";
import { normalizeKycTier } from "@shared/kycTiers";
import {
  useWalletFeatureFlag,
  WALLET_COMING_SOON_SUBTITLE,
  WALLET_COMING_SOON_TITLE,
} from "@/components/hooks/useWalletFeatureFlag";
import { toast } from "sonner";

export default function VerifyIdentity() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user: authUser, authReady } = useAuth();
  const profile = useSelector((state) => state?.user?.user) || {};
  const {
    initiateTier1Kyc,
    completeTier1Kyc,
    requestEmailVerification,
  } = useCloudfunc();

  const [firstName, setFirstName] = useState(profile.firstName || "");
  const [lastName, setLastName] = useState(profile.lastName || "");
  const [phoneNumber, setPhoneNumber] = useState(
    profile.userPhone || profile.phoneNumber || "",
  );
  const [dob, setDob] = useState(profile.dateOfBirth || profile.dob || "");
  const [bvn, setBvn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [completingCallback, setCompletingCallback] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [kycEnabled, setKycEnabled] = useState(true);
  const { walletEnabled } = useWalletFeatureFlag();
  const [errorMsg, setErrorMsg] = useState("");
  const [verifiedWallet, setVerifiedWallet] = useState(null);

  const maxAllowedDob = getMaxAllowedDob();
  const kycTier = normalizeKycTier(profile?.kycTier);
  const emailVerified = Boolean(authUser?.emailVerified);

  useEffect(() => {
    setFirstName((prev) => prev || profile.firstName || "");
    setLastName((prev) => prev || profile.lastName || "");
    setPhoneNumber((prev) => prev || profile.userPhone || profile.phoneNumber || "");
    setDob((prev) => prev || profile.dateOfBirth || profile.dob || "");
  }, [profile.firstName, profile.lastName, profile.userPhone, profile.phoneNumber, profile.dateOfBirth, profile.dob]);

  useEffect(() => {
    if (emailCooldown <= 0) return undefined;
    const t = setInterval(() => setEmailCooldown((c) => (c <= 1 ? 0 : c - 1)), 1000);
    return () => clearInterval(t);
  }, [emailCooldown]);

  useEffect(() => {
    if (!authUser) return undefined;
    const unsub = onSnapshot(
      doc(db, "system_settings", "kyc_tiers"),
      (snap) => {
        if (snap.exists()) {
          setKycEnabled(snap.data()?.kycEnabled !== false);
        }
      },
      () => {},
    );
    return () => unsub();
  }, [authUser?.uid]);

  useEffect(() => {
    if (!authReady || !authUser || !walletEnabled) return;
    const params = new URLSearchParams(location.search);
    const refParam = params.get("reference") || params.get("tx_ref") || "";
    if (!refParam) return;

    let active = true;
    setCompletingCallback(true);
    setErrorMsg("");

    completeTier1Kyc({ reference: refParam })
      .then((res) => {
        if (!active) return;
        if (res?.status === "verified") {
          setVerifiedWallet({
            bankName: res.bankName || "Wema Bank PLC",
            accountNumber: res.accountNumber || null,
          });
          toast.success("BVN verified! Your PayWaka virtual account is now active.");
        } else if (res?.status === "pending") {
          setErrorMsg(
            res.message || "BVN consent is still pending. Please finish authorizing on NIBSS.",
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        const msg = String(err?.message || "").replace(/^FirebaseError:\s*/i, "");
        setErrorMsg(msg || "We could not confirm your BVN consent reference.");
      })
      .finally(() => {
        if (active) setCompletingCallback(false);
      });

    return () => {
      active = false;
    };
  }, [authReady, authUser?.uid, location.search, walletEnabled]);

  const handleResendEmail = async () => {
    if (resendingEmail || emailCooldown > 0) return;
    setResendingEmail(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com";
      const res = await requestEmailVerification({ origin });
      if (res?.status === "already_verified") {
        await auth.currentUser?.reload();
        await auth.currentUser?.getIdToken(true);
        toast.success("Your email is already verified!");
      } else {
        setEmailCooldown(60);
        toast.success("Verification email sent! Please check your inbox.");
      }
    } catch (err) {
      const msg = String(err?.message || "").replace(/^FirebaseError:\s*/i, "");
      toast.error(msg || "Unable to send verification email right now.");
    } finally {
      setResendingEmail(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    if (auth.currentUser.emailVerified) {
      toast.success("Email verified! You can now complete BVN verification.");
    } else {
      toast.info("Email not verified yet. Please click the link sent to your inbox.");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (!emailVerified) {
      setErrorMsg("Please verify your email address before submitting BVN verification.");
      return;
    }

    const dobCheck = validateDateOfBirth(dob);
    if (!dobCheck.valid) {
      setErrorMsg(dobCheck.error);
      return;
    }

    const cleanBvn = bvn.replace(/\D/g, "");
    if (!/^\d{11}$/.test(cleanBvn)) {
      setErrorMsg("Please enter a valid 11-digit BVN.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await initiateTier1Kyc({
        idType: "BVN",
        bvn: cleanBvn,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phoneNumber: phoneNumber.trim(),
        dob,
        origin: typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com",
      });

      if (res?.status === "already_verified") {
        setVerifiedWallet({
          bankName: res.bankName || "Wema Bank PLC",
          accountNumber: res.accountNumber || null,
        });
        toast.success("Your Tier 1 BVN verification is already complete.");
        return;
      }

      if (res?.status === "redirect_required" && res?.redirectUrl) {
        window.location.assign(res.redirectUrl);
        return;
      }

      toast.info("BVN verification session created.");
    } catch (err) {
      const msg = String(err?.message || "").replace(/^FirebaseError:\s*/i, "");
      setErrorMsg(msg || "Could not start BVN verification. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const showVerifiedState = kycTier >= 1 || Boolean(verifiedWallet);

  return (
    <DashboardLayout>
      <div className="max-w-xl mx-auto py-4 space-y-5">
        <div className="space-y-1">
          <h1 className="pw-page-title text-foreground">
            Tier 1 Identity Verification (BVN)
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Under Central Bank of Nigeria (CBN) rules, verifying your 11-digit BVN is required before PayWaka can issue your virtual account number or enable transfers and bill payments.
          </p>
        </div>

        {completingCallback ? (
          <div className="pw-glass-hero p-8 text-center space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-brand-400 mx-auto" />
            <p className="text-sm font-bold text-foreground">
              Confirming your BVN consent and activating your wallet...
            </p>
          </div>
        ) : showVerifiedState ? (
          <div className="pw-glass-hero p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-pill bg-brand-500/15 border border-brand-400/30 flex items-center justify-center text-brand-400 shrink-0">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-foreground">
                  Tier 1 Verified
                </h2>
                <p className="text-xs text-muted-foreground">
                  Limits: ₦50,000 single &bull; ₦300,000 daily &bull; ₦300,000 max balance
                </p>
              </div>
            </div>

            {(verifiedWallet?.accountNumber || profile.accountNumber) && (
              <div className="pw-panel p-4 flex items-center gap-3">
                <Building2 className="h-5 w-5 text-brand-400 shrink-0" />
                <div>
                  <p className="text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    {verifiedWallet?.bankName || profile.bankName || "Wema Bank PLC"}
                  </p>
                  <p className="pw-code text-lg font-black text-brand-400">
                    {verifiedWallet?.accountNumber || profile.accountNumber}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button onClick={() => navigate("/wallet")} className="flex-1 h-11 font-bold">
                <span>Go to My Wallet</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
              {kycTier < 3 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate("/auth/upgrade-kyc")}
                  className="flex-1 h-11 font-bold"
                >
                  <span>Upgrade to Tier 2 / 3</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        ) : !emailVerified ? (
          <div className="pw-glass-hero p-6 space-y-4 border-amber-500/30">
            <div className="flex items-start gap-3">
              <MailWarning className="h-6 w-6 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-foreground">
                  Verify your email first
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Please confirm your email address ({authUser?.email}) before starting BVN verification.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={resendingEmail || emailCooldown > 0}
                onClick={handleResendEmail}
              >
                {resendingEmail
                  ? "Sending..."
                  : emailCooldown > 0
                    ? `Resend (${emailCooldown}s)`
                    : "Resend Verification Email"}
              </Button>
              <Button type="button" onClick={handleRefreshVerification}>
                <RefreshCw className="h-4 w-4" />
                <span>I&apos;ve Verified My Email</span>
              </Button>
            </div>
          </div>
        ) : !walletEnabled ? (
          <div
            data-testid="verify-identity-wallet-coming-soon"
            className="pw-glass-hero p-6 space-y-4 border-brand-400/30"
          >
            <div className="flex items-start gap-3">
              <Clock className="h-6 w-6 text-brand-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-foreground">
                  {WALLET_COMING_SOON_TITLE}
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {WALLET_COMING_SOON_SUBTITLE}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button type="button" variant="outline" onClick={() => navigate("/earn")}>
                Earn Points
              </Button>
              <Button type="button" onClick={() => navigate("/services/meals")}>
                <span>Explore Meal Vouchers</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="pw-glass-hero p-5 sm:p-6 space-y-4">
            {!kycEnabled && (
              <div className="pw-panel border-amber-500/35 bg-amber-500/10 p-3.5 flex items-start gap-2.5 text-xs text-amber-200">
                <Clock className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  BVN consent verification is currently paused in system settings while bank provider activation completes.
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="pw-panel border-destructive/35 bg-destructive/10 p-3.5 flex items-start gap-2.5 text-xs text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="kyc-firstName">Legal First Name</Label>
                <Input
                  id="kyc-firstName"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                  placeholder="Matches BVN"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="kyc-lastName">Legal Last Name</Label>
                <Input
                  id="kyc-lastName"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                  placeholder="Matches BVN"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="kyc-phone">Phone Number</Label>
                <Input
                  id="kyc-phone"
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  required
                  placeholder="08012345678"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="kyc-dob">Date of Birth (18+)</Label>
                <Input
                  id="kyc-dob"
                  type="date"
                  min="1900-01-01"
                  max={maxAllowedDob}
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="kyc-bvn">11-Digit BVN</Label>
              <Input
                id="kyc-bvn"
                inputMode="numeric"
                maxLength={11}
                value={bvn}
                onChange={(e) => setBvn(e.target.value.replace(/\D/g, "").slice(0, 11))}
                required
                placeholder="222XXXXXXXX"
                className="pw-code"
              />
              <p className="text-[11px] text-muted-foreground">
                Verified securely via Flutterwave NIBSS BVN Consent. PayWaka never stores your raw 11-digit BVN.
              </p>
            </div>

            <Button
              type="submit"
              disabled={submitting || !kycEnabled}
              className="w-full h-11 font-bold"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Starting BVN Consent...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Verify BVN &amp; Activate Wallet</span>
                </>
              )}
            </Button>
          </form>
        )}
      </div>
    </DashboardLayout>
  );
}
