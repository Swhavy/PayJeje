import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Lock,
  ShieldCheck,
  Wallet as WalletIcon,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ReceiptStatusPill } from "@/components/receipts/ReceiptParts";
import { formatNaira } from "@/lib/format";
import { useAccountLimits } from "@/components/hooks/useAccountLimits";
import {
  useWalletFeatureFlag,
  WALLET_COMING_SOON_SUBTITLE,
  WALLET_COMING_SOON_TITLE,
} from "@/components/hooks/useWalletFeatureFlag";
import { cn } from "@/lib/utils";

export default function AccountLimitsCard({ compact = false, className = "" }) {
  const navigate = useNavigate();
  const { walletEnabled } = useWalletFeatureFlag();
  const {
    summary,
    kycTier,
    tierLabel,
    withdrawalsLocked,
    accountStatus,
    txCount,
  } = useAccountLimits();

  const isLocked =
    withdrawalsLocked ||
    accountStatus.toLowerCase() === "suspended" ||
    accountStatus.toLowerCase() === "closed";

  const statusPill = !walletEnabled
    ? { status: "pending", label: "COMING SOON" }
    : isLocked
      ? { status: "failed", label: "OUTGOING LOCKED" }
      : kycTier < 1
        ? { status: "pending", label: "KYC REQUIRED" }
        : { status: "success", label: tierLabel.toUpperCase() };

  return (
    <Card className={cn("overflow-hidden", className)} data-testid="account-limits-card">
      <CardHeader className="border-b border-border pb-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <CardTitle>Account Limits &amp; KYC Tier</CardTitle>
              <ReceiptStatusPill status={statusPill.status} label={statusPill.label} />
            </div>
            <CardDescription className="mt-1">
              Resets daily at 12:00 AM WAT (Africa/Lagos) · {txCount}{" "}
              {txCount === 1 ? "outflow" : "outflows"} today
            </CardDescription>
          </div>

          {walletEnabled && kycTier < 1 && (
            <Button
              type="button"
              size="sm"
              onClick={() => navigate("/auth/verify-kyc")}
              className="w-full sm:w-auto shrink-0"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Complete BVN KYC</span>
              <ArrowUpRight className="h-4 w-4" />
            </Button>
          )}
          {walletEnabled && (kycTier === 1 || kycTier === 2) && !isLocked && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => navigate("/auth/upgrade-kyc")}
              className="w-full sm:w-auto shrink-0"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Upgrade Tier</span>
              <ArrowUpRight className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 space-y-4">
        {!walletEnabled && (
          <div className="p-3.5 rounded-panel bg-brand-tint/60 border border-brand-400/30 text-xs flex items-start gap-2.5">
            <Clock className="h-4 w-4 text-brand-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-foreground">{WALLET_COMING_SOON_TITLE}</p>
              <p className="text-muted-foreground leading-relaxed">
                {WALLET_COMING_SOON_SUBTITLE}
              </p>
            </div>
          </div>
        )}

        {walletEnabled && isLocked && (
          <div className="p-3.5 rounded-panel bg-rose-500/10 border border-rose-500/30 text-xs flex items-start gap-2.5">
            <Lock className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-rose-300">
                Outgoing transactions are temporarily locked
              </p>
              <p className="text-muted-foreground leading-relaxed">
                You can still log in and check your balance. Withdrawals, P2P transfers, and bill payments are paused pending review. Contact{" "}
                <span className="font-semibold text-foreground">support@paywakaapp.com</span> if you need help.
              </p>
            </div>
          </div>
        )}

        {walletEnabled && kycTier < 1 && (
          <div className="p-3.5 rounded-panel bg-amber-500/10 border border-amber-500/30 text-xs flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-amber-300">
                Tier 0 (Unverified) — Outgoing Transfers &amp; Virtual Accounts Locked
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Per Central Bank of Nigeria (CBN) regulations, unverified accounts have a{" "}
                <span className="font-semibold text-foreground">₦0</span> transaction limit. You can view your balance anytime; complete your 11-digit BVN check to unlock Tier 1 limits (₦50,000 single · ₦300,000 daily).
              </p>
            </div>
          </div>
        )}

        {summary.isNearMaxBalance && kycTier >= 1 && (
          <div
            data-testid="limits-near-cap-warning"
            className="p-3.5 rounded-panel bg-amber-500/10 border border-amber-500/35 text-xs flex items-start gap-2.5"
          >
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-amber-300">
                {summary.isAtMaxBalance
                  ? "Wallet balance has reached your tier maximum"
                  : `Approaching your ${summary.label} max wallet balance`}
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Remaining deposit headroom:{" "}
                <span className="pw-num font-bold text-foreground">
                  {formatNaira(summary.balanceHeadroomNaira || 0)}
                </span>{" "}
                out of{" "}
                <span className="pw-num font-semibold text-foreground">
                  {formatNaira(summary.maxBalanceNaira)}
                </span>
                . Any inbound transfer pushing your balance above your tier cap will be automatically returned to the sender&apos;s bank.
              </p>
            </div>
          </div>
        )}

        {/* Limit Metrics Grid */}
        <div
          className={cn(
            "grid grid-cols-1 gap-2.5",
            compact ? "sm:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4",
          )}
        >
          <div className="pw-panel p-3 space-y-1">
            <span className="pw-label block">SINGLE TX LIMIT</span>
            <p className="pw-num text-base font-extrabold text-foreground">
              {summary.canTransact ? formatNaira(summary.singleLimitNaira) : "Blocked (₦0)"}
            </p>
          </div>

          <div className="pw-panel p-3 space-y-1">
            <span className="pw-label block">DAILY LIMIT</span>
            <p className="pw-num text-base font-extrabold text-foreground">
              {summary.canTransact ? formatNaira(summary.dailyLimitNaira) : "Blocked (₦0)"}
            </p>
          </div>

          <div className="pw-panel p-3 space-y-1">
            <span className="pw-label block">MAX WALLET BALANCE</span>
            <p className="pw-num text-base font-extrabold text-foreground">
              {summary.maxBalanceNaira === null
                ? "No hard cap"
                : formatNaira(summary.maxBalanceNaira)}
            </p>
          </div>

          {!compact && (
            <div className="pw-panel p-3 space-y-1 border-brand-400/25 bg-brand-tint/60">
              <span className="pw-label text-brand-400 block">REMAINING TODAY</span>
              <p className="pw-num text-base font-extrabold text-brand-400">
                {summary.canTransact ? formatNaira(summary.remainingTodayNaira) : "₦0.00"}
              </p>
            </div>
          )}
        </div>

        {/* Daily Outflow Progress */}
        <div className="pw-panel p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-muted-foreground flex items-center gap-1.5">
              <WalletIcon className="h-3.5 w-3.5 text-brand-400" />
              Used Today vs Remaining Today
            </span>
            <span className="pw-num font-bold text-foreground">
              {formatNaira(summary.usedTodayNaira)} used ·{" "}
              <span className="text-brand-400">
                {formatNaira(summary.remainingTodayNaira)} left
              </span>
            </span>
          </div>
          <div className="h-2 w-full rounded-pill bg-muted overflow-hidden">
            <div
              className={cn(
                "h-full rounded-pill transition-all duration-300",
                summary.dailyUsedPercent >= 90
                  ? "bg-amber-400"
                  : "bg-brand-500",
              )}
              style={{ width: `${summary.dailyUsedPercent}%` }}
            />
          </div>
        </div>

        {/* Fee Disclosure */}
        <div className="text-[11px] text-muted-foreground leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-1 pt-1 border-t border-border/60">
          <span>
            <strong className="text-foreground">Bank Withdrawal Fees:</strong>{" "}
            ₦10 (≤ ₦5,000) · ₦25 (₦5,001–₦50,000) · ₦50 (&gt; ₦50,000).
          </span>
          <span className="text-brand-400 font-semibold shrink-0">
            PayWaka P2P &amp; Deposits: ₦0 PayWaka fee
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
