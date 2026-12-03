import { useEffect, useState } from "react";
import {
  Building2,
  Wallet,
  Share2,
  ShieldCheck,
  ArrowDownLeft,
  AlertTriangle,
  Clock,
  Info,
  Copy,
  Check,
  MessageCircle,
  Send,
  Mail,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ModalPortal from "@/components/ui/ModalPortal";
import {
  ReceiptCopyButton,
  ReceiptStatusPill,
  ReceiptStrip,
} from "@/components/receipts/ReceiptParts";
import { toast } from "sonner";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { normalizeKycTier } from "@shared/kycTiers";
import { useAccountLimits } from "@/components/hooks/useAccountLimits";
import {
  useWalletFeatureFlag,
  WALLET_COMING_SOON_SUBTITLE,
  WALLET_COMING_SOON_TITLE,
} from "@/components/hooks/useWalletFeatureFlag";
import { formatNaira } from "@/lib/format";
import { copyToClipboard } from "@/lib/clipboard";
import {
  attemptNativeShare,
  buildDesktopAppShareUrls,
  launchDesktopAppProtocol,
} from "@/lib/nativeShare";

export default function AccountDetailsDialog({
  accountNumber,
  bankName,
  barterId,
  userName,
  open,
  isClose,
}) {
  const navigate = useNavigate();
  const user = useSelector((state) => state?.user?.user) || {};
  const kycTier = normalizeKycTier(user?.kycTier);
  const { summary: limitSummary, tierLabel } = useAccountLimits();
  const { walletEnabled } = useWalletFeatureFlag();
  const [activeTab, setActiveTab] = useState("bank"); // "bank" | "p2p"
  const [desktopSharePayload, setDesktopSharePayload] = useState(null);
  const [copiedShareText, setCopiedShareText] = useState(false);

  useEffect(() => {
    if (!open) {
      setDesktopSharePayload(null);
      setCopiedShareText(false);
    }
  }, [open]);

  const rawAccountNumber = String(accountNumber || user.accountNumber || "").trim();
  const hasRealAccount = Boolean(
    rawAccountNumber &&
    !rawAccountNumber.includes("•") &&
    !/^0+$/.test(rawAccountNumber),
  );
  const resolvedAccount = hasRealAccount ? rawAccountNumber : "••••••••••";
  const resolvedBank = bankName || user.bankName || "Virtual Bank";
  const resolvedBarterId = barterId || user.barter_id || user.barterID || "";
  const resolvedName =
    userName ||
    user.userName ||
    `${user.firstName || ""} ${user.lastName || ""}`.trim() ||
    "PayWaka User";

  const shareDetails = async (type) => {
    const title =
      type === "p2p" ? "PayWaka Barter ID" : "PayWaka Account Details";
    const text =
      type === "p2p"
        ? `Pay me on PayWaka instantly with ₦0 fee!\nMy Barter ID: ${resolvedBarterId}\nPayWaka Tag: @${user.userName || resolvedName}`
        : `Fund my PayWaka Virtual Account (No deposit fee from PayWaka):\nBank: ${resolvedBank}\nAccount Number: ${resolvedAccount}\nAccount Name: PayWaka - ${resolvedName}`;

    const res = await attemptNativeShare({ title, text });
    if (res.status === "completed") {
      toast.success("Account details shared!");
      return;
    }
    if (res.status === "handed_off" || res.status === "cancelled") {
      return;
    }

    const { ok } = await copyToClipboard(text);
    setDesktopSharePayload({ type, title, text });
    if (ok) {
      setCopiedShareText(true);
      setTimeout(() => setCopiedShareText(false), 2000);
      toast.success("Account details copied — pick a desktop app to share!");
    } else {
      toast.info("Pick a desktop app below to share your details.");
    }
  };

  const renderDesktopShareOptions = (type) => {
    if (!desktopSharePayload || desktopSharePayload.type !== type) return null;
    const urls = buildDesktopAppShareUrls({
      title: desktopSharePayload.title,
      text: desktopSharePayload.text,
    });
    return (
      <div
        data-testid="account-desktop-share-panel"
        className="pw-panel p-3 space-y-2.5 border-brand-400/25"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-brand-400">
            Share via Desktop App
          </span>
          <button
            type="button"
            onClick={async () => {
              const { ok } = await copyToClipboard(desktopSharePayload.text);
              if (ok) {
                setCopiedShareText(true);
                setTimeout(() => setCopiedShareText(false), 2000);
                toast.success("Account details copied to clipboard!");
              }
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
          >
            {copiedShareText ? (
              <>
                <Check className="h-3 w-3 text-brand-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy
              </>
            )}
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => launchDesktopAppProtocol(urls.whatsapp)}
            className="h-9 rounded-xl bg-brand-tint hover:bg-brand-400/20 border border-brand-400/30 text-brand-400 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            <span>WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={() => launchDesktopAppProtocol(urls.telegram)}
            className="h-9 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-400 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Send className="h-3.5 w-3.5 shrink-0" />
            <span>Telegram</span>
          </button>
          <button
            type="button"
            onClick={() => launchDesktopAppProtocol(urls.mail)}
            className="h-9 rounded-xl bg-muted/60 hover:bg-muted border border-border text-foreground text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Mail className="h-3.5 w-3.5 shrink-0" />
            <span>Mail</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <ModalPortal
      isOpen={Boolean(open)}
      onClose={() => isClose?.(false)}
      variant="sheet"
      noPadding
      maxWidthClass="max-w-[440px]"
      ariaLabel="Receive Funds"
    >
      <ReceiptStrip />

      <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-border shrink-0">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h2 className="text-card-title text-foreground">Receive Funds</h2>
            <ReceiptStatusPill status="success" label="NO DEPOSIT FEE" />
          </div>
          <p className="text-caption text-muted-foreground">
            Fund via Bank Transfer or PayWaka P2P
          </p>
        </div>
        <button
          type="button"
          onClick={() => isClose?.(false)}
          aria-label="Close account details"
          className="pw-tap pw-pressable inline-flex items-center justify-center rounded-panel hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 pb-safe">
        {!walletEnabled ? (
          <div
            data-testid="account-wallet-coming-soon"
            className="pw-panel p-5 space-y-3 text-center border-brand-400/25"
          >
            <div className="pw-tile h-12 w-12 mx-auto">
              <Clock className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-extrabold text-foreground">
                {WALLET_COMING_SOON_TITLE}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {WALLET_COMING_SOON_SUBTITLE}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => isClose?.(false)}
              className="w-full"
            >
              Got it
            </Button>
          </div>
        ) : (
          <>
        {/* Segmented Mode Selector */}
        <div className="pw-segmented grid grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab("bank");
              setDesktopSharePayload(null);
            }}
            className={cn(
              "min-h-10 text-xs font-bold rounded-pill transition-all",
              activeTab === "bank"
                ? "bg-card text-foreground shadow-sm border border-border/80"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Bank Transfer
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("p2p");
              setDesktopSharePayload(null);
            }}
            className={cn(
              "min-h-10 text-xs font-bold rounded-pill transition-all",
              activeTab === "p2p"
                ? "bg-card text-brand-400 shadow-sm border border-brand-400/30"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            PayWaka P2P
          </button>
        </div>

        {/* TAB 1: BANK TRANSFER */}
        {activeTab === "bank" && (
          <div className="space-y-4">
            {kycTier < 1 && !hasRealAccount ? (
              <div
                data-testid="account-kyc-lock"
                className="pw-panel p-5 space-y-3.5 text-center border-brand-400/25"
              >
                <div className="pw-tile h-12 w-12 mx-auto">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-foreground">
                    Complete BVN KYC to Activate Your Virtual Account
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Under Central Bank of Nigeria (CBN) rules, PayWaka verifies your 11-digit BVN before issuing your virtual bank account number.
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    isClose?.(false);
                    navigate("/auth/verify-kyc");
                  }}
                  className="w-full"
                >
                  Complete BVN Verification
                </Button>
              </div>
            ) : (
              <>
                {kycTier < 1 && hasRealAccount && (
                  <div className="p-3 rounded-panel bg-amber-500/10 border border-amber-500/35 text-xs space-y-2">
                    <p className="font-bold text-amber-300">
                      Complete KYC to unlock transfers &amp; bills
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Deposits into this account still credit to your balance, but withdrawals, P2P transfers, and bill purchases remain locked under CBN rules until you complete BVN verification.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        isClose?.(false);
                        navigate("/auth/verify-kyc");
                      }}
                      className="h-8 text-xs font-bold"
                    >
                      Complete BVN Check
                    </Button>
                  </div>
                )}

                <div className="pw-panel p-4 space-y-3.5">
                  <div className="flex items-center gap-3">
                    <div className="pw-tile h-10 w-10">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="pw-label block">BANK NAME</span>
                      <p className="text-sm font-bold text-foreground truncate">
                        {resolvedBank}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-border">
                    <span className="pw-label block">VIRTUAL ACCOUNT NUMBER</span>
                    <div className="flex items-center justify-between gap-3 rounded-panel bg-background/60 p-3 border border-border/80">
                      <p className="pw-code text-xl font-black tracking-wider text-brand-400">
                        {resolvedAccount}
                      </p>
                      <ReceiptCopyButton value={resolvedAccount} label="Account Number" />
                    </div>
                  </div>

                  <div className="pt-1">
                    <span className="pw-label block">ACCOUNT NAME</span>
                    <p className="text-xs font-bold text-foreground mt-0.5">
                      PayWaka - {resolvedName}
                    </p>
                  </div>

                  {kycTier >= 1 && (
                    <div
                      data-testid="account-deposit-limit-note"
                      className="pt-2.5 border-t border-border/80 flex items-start gap-2 text-[11px] text-muted-foreground leading-relaxed"
                    >
                      <Info className="h-3.5 w-3.5 text-brand-400 shrink-0 mt-0.5" />
                      <span>
                        {limitSummary.maxBalanceNaira !== null ? (
                          <>
                            Max per deposit:{" "}
                            <strong className="pw-num text-foreground">
                              {formatNaira(limitSummary.singleLimitNaira)}
                            </strong>{" "}
                            ({tierLabel}). Larger transfers or deposits pushing your balance above{" "}
                            <strong className="pw-num text-foreground">
                              {formatNaira(limitSummary.maxBalanceNaira)}
                            </strong>{" "}
                            will be automatically returned to the sender&apos;s bank.
                          </>
                        ) : (
                          <>
                            Single deposit limit up to{" "}
                            <strong className="pw-num text-foreground">
                              {formatNaira(limitSummary.singleLimitNaira)}
                            </strong>{" "}
                            ({tierLabel}). No hard wallet balance cap.
                          </>
                        )}
                      </span>
                    </div>
                  )}
                </div>

                {kycTier >= 1 && limitSummary.isNearMaxBalance && (
                  <div
                    data-testid="near-cap-warning"
                    className="p-3 rounded-panel bg-amber-500/10 border border-amber-500/35 text-xs flex items-start gap-2"
                  >
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold text-amber-300">
                        {limitSummary.isAtMaxBalance
                          ? "Wallet balance is at your tier limit"
                          : `Near ${tierLabel} balance limit`}
                      </p>
                      <p className="text-muted-foreground leading-relaxed">
                        Remaining deposit headroom:{" "}
                        <strong className="pw-num text-foreground">
                          {formatNaira(limitSummary.balanceHeadroomNaira || 0)}
                        </strong>{" "}
                        of{" "}
                        <span className="pw-num font-semibold text-foreground">
                          {formatNaira(limitSummary.maxBalanceNaira)}
                        </span>
                        .
                      </p>
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-panel bg-brand-tint border border-brand-400/25 text-brand-400 text-caption flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    No deposit fee from PayWaka. Transfers credit in real time. Bank withdrawals carry standard NIP fees (₦10–₦50), shown before confirmation.
                  </span>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => shareDetails("bank")}
                  className="w-full"
                >
                  <Share2 className="h-4 w-4" />
                  <span>Share Bank Details</span>
                </Button>

                {renderDesktopShareOptions("bank")}
              </>
            )}
          </div>
        )}

        {/* TAB 2: PAYWAKA P2P (BARTER ID) */}
        {activeTab === "p2p" && (
          <div className="space-y-4">
            <div className="pw-panel p-4 space-y-3.5 border-brand-400/25">
              <div className="flex items-center gap-3">
                <div className="pw-tile h-10 w-10">
                  <Wallet className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <span className="pw-label block">PAYWAKA USERNAME</span>
                  <p className="text-sm font-bold text-foreground truncate">
                    @{user.userName || resolvedName}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-border">
                <div className="flex items-center justify-between gap-2">
                  <span className="pw-label">15-DIGIT BARTER ID</span>
                  <ReceiptStatusPill status="success" label="INSTANT" className="text-[9px]" />
                </div>

                {resolvedBarterId ? (
                  <div className="flex items-center justify-between gap-3 rounded-panel bg-background/60 p-3 border border-border/80">
                    <p className="pw-code text-lg font-black tracking-wider text-brand-400 truncate">
                      {resolvedBarterId}
                    </p>
                    <ReceiptCopyButton value={resolvedBarterId} label="Barter ID" />
                  </div>
                ) : (
                  <div className="p-3 rounded-panel bg-card border border-border text-center">
                    <p className="text-caption text-muted-foreground">
                      Provisioning your Barter ID. Click Refresh Balance on the dashboard.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="p-3 rounded-panel bg-brand-tint border border-brand-400/25 text-brand-400 text-caption flex items-center gap-2">
              <ArrowDownLeft className="h-4 w-4 shrink-0" />
              <span>Zero fees on all inbound PayWaka P2P transfers.</span>
            </div>

            {resolvedBarterId && (
              <>
                <Button
                  type="button"
                  onClick={() => shareDetails("p2p")}
                  className="w-full"
                >
                  <Share2 className="h-4 w-4" />
                  <span>Share My Barter ID</span>
                </Button>

                {renderDesktopShareOptions("p2p")}
              </>
            )}
          </div>
        )}
          </>
        )}
      </div>
    </ModalPortal>
  );
}
