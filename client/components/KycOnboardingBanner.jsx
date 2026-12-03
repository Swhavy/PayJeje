import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { MailWarning, RefreshCw, ShieldCheck, ArrowRight, Clock } from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { toast } from "sonner";
import { auth, db } from "@/firebaseConfig";
import { useAuth } from "@/components/AuthProvider";
import useCloudfunc from "@/components/useCloudfunc";
import { Button } from "@/components/ui/button";
import { normalizeKycTier } from "@shared/kycTiers";
import {
  useWalletFeatureFlag,
  WALLET_COMING_SOON_SUBTITLE,
  WALLET_COMING_SOON_TITLE,
} from "@/components/hooks/useWalletFeatureFlag";

export default function KycOnboardingBanner() {
  const location = useLocation();
  const { user: authUser, authReady } = useAuth();
  const profile = useSelector((state) => state?.user?.user) || {};
  const { requestEmailVerification } = useCloudfunc();
  const { walletEnabled } = useWalletFeatureFlag();

  const [resending, setResending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [kycEnabled, setKycEnabled] = useState(true);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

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

  if (!authReady || !authUser) return null;

  const isOnVerifyRoute = location.pathname.toLowerCase().startsWith("/auth/verify-kyc");
  if (isOnVerifyRoute) return null;

  const emailVerified = Boolean(authUser.emailVerified);
  const kycTier = normalizeKycTier(profile?.kycTier);
  const hasExistingAccount = Boolean(profile?.accountNumber || profile?.account_number);
  const balance = Number(profile?.walletBalance || 0);

  const handleResendEmail = async () => {
    if (resending || cooldown > 0) return;
    setResending(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com";
      const res = await requestEmailVerification({ origin });
      if (res?.status === "already_verified") {
        await auth.currentUser?.reload();
        await auth.currentUser?.getIdToken(true);
        toast.success("Your email is already verified!");
      } else {
        setCooldown(60);
        toast.success("Verification email sent! Please check your inbox and spam folder.");
      }
    } catch (err) {
      const msg = String(err?.message || "").replace(/^FirebaseError:\s*/i, "");
      toast.error(msg || "Unable to send verification email right now.");
    } finally {
      setResending(false);
    }
  };

  const handleRefreshEmailStatus = async () => {
    if (refreshing || !auth.currentUser) return;
    setRefreshing(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        toast.success(
          walletEnabled
            ? "Email verified! Now complete your quick BVN check to activate your wallet."
            : "Email verified! Explore Meal Vouchers, Streaks & Referrals while PayWaka wallets launch.",
        );
      } else {
        toast.info("Email is not verified yet. Please tap the verification link in your inbox.");
      }
    } catch {
      toast.error("Could not refresh verification status.");
    } finally {
      setRefreshing(false);
    }
  };

  if (!emailVerified) {
    return (
      <div
        data-testid="verify-email-card"
        className="mb-4 pw-panel border-amber-500/35 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-panel bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0 text-amber-400">
            <MailWarning className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-foreground">Verify your email</p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              We sent a verification link to{" "}
              <span className="font-semibold text-foreground">{authUser.email}</span>.{" "}
              {walletEnabled
                ? "Verify your email first, then complete a quick BVN identity check to get your PayWaka virtual account number (required under CBN rules)."
                : "Verify your email first to secure your account and unlock Meal Vouchers, Daily Streaks & Referrals. Wallets & BVN checks launch soon."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={resending || cooldown > 0}
            onClick={handleResendEmail}
            className="h-9 text-xs font-bold border-amber-500/40"
          >
            {resending
              ? "Sending..."
              : cooldown > 0
                ? `Resend (${cooldown}s)`
                : "Resend Verification Email"}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={refreshing}
            onClick={handleRefreshEmailStatus}
            className="h-9 text-xs font-bold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>I&apos;ve Verified</span>
          </Button>
        </div>
      </div>
    );
  }

  if (!walletEnabled) {
    return (
      <div
        data-testid="wallet-coming-soon-card"
        className="mb-4 pw-panel border-brand-400/30 bg-brand-tint/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-panel bg-brand-500/15 border border-brand-400/30 flex items-center justify-center shrink-0 text-brand-400">
            <Clock className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-foreground">
              {WALLET_COMING_SOON_TITLE}
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {WALLET_COMING_SOON_SUBTITLE}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button asChild variant="outline" size="sm" className="h-9 text-xs font-bold">
            <Link to="/earn">Earn Points</Link>
          </Button>
          <Button asChild size="sm" className="h-9 text-xs font-bold">
            <Link to="/services/meals">
              <span>Meal Vouchers</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  if (kycTier < 1) {
    return (
      <div
        data-testid="complete-kyc-card"
        className="mb-4 pw-panel border-brand-400/35 bg-brand-tint/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-panel bg-brand-500/15 border border-brand-400/30 flex items-center justify-center shrink-0 text-brand-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-foreground">
              Complete KYC to activate your wallet
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {hasExistingAccount
                ? `Under CBN rules, unverified wallets cannot send money or pay bills (your balance of ₦${balance.toLocaleString("en-NG")} and incoming deposits remain safe). Complete your quick BVN check to unlock withdrawals, P2P transfers, and bill payments.`
                : "Verify your 11-digit BVN (under CBN rules) to generate your dedicated PayWaka virtual account number and unlock transfers and bill payments."}
            </p>
            {!kycEnabled && (
              <p className="text-[11px] font-semibold text-amber-400 inline-flex items-center gap-1 pt-0.5">
                <Clock className="h-3 w-3" />
                <span>BVN verification is currently paused while bank provider activation completes.</span>
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0">
          <Button asChild size="sm" className="h-9 text-xs font-bold">
            <Link to="/auth/verify-kyc">
              <span>{kycEnabled ? "Complete BVN Check" : "View KYC Status"}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
