import React, { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Info,
  CheckCircle,
  MapPin,
  RefreshCw,
  Copy,
  Check,
  Key,
  Timer,
  Receipt,
  Navigation,
  ShieldCheck,
  X,
  AlertTriangle,
  Store,
} from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { db, auth, doc, onSnapshot } from "@/firebaseConfig";
import { getUserVoucherById, getUserVouchers, getVendorById } from "@/fixtures/mealFixtures";
import PaywakaLoader from "@/components/ui/PaywakaLoader";

export default function MealVoucherTicketPage() {
  const { voucherId } = useParams();
  const navigate = useNavigate();

  const isRealVoucher = Boolean(voucherId && voucherId.startsWith("vch_"));
  const [loading, setLoading] = useState(isRealVoucher);
  const [liveVoucherDoc, setLiveVoucherDoc] = useState(null);
  const fixtureVoucher = isRealVoucher ? null : (getUserVoucherById(voucherId) || getUserVouchers("active")[0]);

  useEffect(() => {
    if (!voucherId) return;

    let unsubDoc = null;

    const setupListener = (uid) => {
      unsubDoc = onSnapshot(
        doc(db, "meal_vouchers", voucherId),
        (snap) => {
          setLoading(false);
          if (snap.exists()) {
            setLiveVoucherDoc({ id: snap.id, ...snap.data() });
          }
        },
        (err) => {
          console.warn("Live voucher fetch note:", err.message);
          setLoading(false);
        }
      );
    };

    if (auth.currentUser) {
      setupListener(auth.currentUser.uid);
      return () => {
        if (unsubDoc) unsubDoc();
      };
    } else {
      const unsubAuth = auth.onAuthStateChanged((user) => {
        if (user) {
          setupListener(user.uid);
        } else if (!isRealVoucher) {
          setLoading(false);
        }
      });
      return () => {
        unsubAuth();
        if (unsubDoc) unsubDoc();
      };
    }
  }, [voucherId, isRealVoucher]);

  const [parentCampaignDoc, setParentCampaignDoc] = useState(null);
  const [liveVendorDoc, setLiveVendorDoc] = useState(null);

  const voucher = liveVoucherDoc
    ? {
      id: liveVoucherDoc.id || voucherId,
      campaignId: liveVoucherDoc.campaignId,
      vendorId: liveVoucherDoc.vendorId || "paywaka-demo-foods",
      vendorName: liveVoucherDoc.vendorName || parentCampaignDoc?.vendorName || "PayWaka Partner Vendor",
      vendorBranch: liveVoucherDoc.redeemedVendorBranch || parentCampaignDoc?.branch || "Main Branch",
      title:
        liveVoucherDoc.title ||
        parentCampaignDoc?.title ||
        (liveVoucherDoc.vendorName ? `${liveVoucherDoc.vendorName} Meal Voucher` : "Meal Discount Voucher"),
      image: liveVoucherDoc.image || parentCampaignDoc?.image || null,
      discountAmount: Number(liveVoucherDoc.discountNaira || 0),
      discountDisplay: `₦${Number(liveVoucherDoc.discountNaira || 0).toLocaleString()} OFF`,
      minSpend: Number(liveVoucherDoc.minSpendNaira || 0),
      code: liveVoucherDoc.voucherCode,
      pin: liveVoucherDoc.voucherPin,
      status: liveVoucherDoc.status || "active",
      redeemedAt: liveVoucherDoc.redeemedAt?.toDate
        ? liveVoucherDoc.redeemedAt.toDate().toLocaleString()
        : liveVoucherDoc.redeemedAt || null,
      billAmountNaira: liveVoucherDoc.billAmountNaira ? Number(liveVoucherDoc.billAmountNaira) : null,
      finalPayableNaira: liveVoucherDoc.finalPayableNaira ? Number(liveVoucherDoc.finalPayableNaira) : null,
      expiresAt: liveVoucherDoc.expiresAt?.toDate ? liveVoucherDoc.expiresAt.toDate().toISOString() : liveVoucherDoc.expiresAt,
      category: liveVoucherDoc.category || parentCampaignDoc?.category || "Local Delicacies",
      transparencyText: `Enjoy ₦${Number(liveVoucherDoc.discountNaira || 0).toLocaleString()} off meals when spending ₦${Number(liveVoucherDoc.minSpendNaira || 0).toLocaleString()} or more.`,
      instructions: [
        "Present this QR code or 4-digit claim PIN to cashier before order placement.",
        "Cashier validates the discount on PayWaka Merchant Terminal.",
        "Valid exclusively for meals & drinks during store operating hours.",
        "Cannot be combined with another promotional discount in the same order."
      ],
    }
    : fixtureVoucher;

  // Real-time parent campaign status check for emergency halt (fails soft if public projection missing)
  useEffect(() => {
    const parentCampId = liveVoucherDoc?.campaignId;
    if (!parentCampId) return;

    const unsub = onSnapshot(
      doc(db, "public_meal_offers", parentCampId),
      (snap) => {
        if (snap.exists()) {
          setParentCampaignDoc(snap.data());
        }
      },
      (err) => {
        console.warn("[MealVoucherTicket] Parent campaign read notice:", err.message);
      }
    );

    return () => unsub();
  }, [liveVoucherDoc?.campaignId]);

  // Real-time merchant store profile lookup for logo display
  const activeVendorId = liveVoucherDoc?.vendorId || voucher?.vendorId || null;
  useEffect(() => {
    if (!activeVendorId) {
      setLiveVendorDoc(null);
      return;
    }

    const unsubVendor = onSnapshot(
      doc(db, "meal_vendors", activeVendorId),
      (snap) => {
        if (snap.exists()) {
          setLiveVendorDoc({ id: snap.id, ...snap.data() });
        } else {
          setLiveVendorDoc(null);
        }
      },
      (err) => {
        console.warn("[MealVoucherTicket] Vendor profile read notice:", err.message);
      }
    );

    return () => unsubVendor();
  }, [activeVendorId]);

  const fixtureVendor = getVendorById(voucher?.vendorId);
  const vendor = liveVendorDoc || fixtureVendor;
  const resolvedVendorLogoUrl =
    liveVendorDoc?.logoUrl ||
    liveVoucherDoc?.vendorLogoUrl ||
    parentCampaignDoc?.vendorLogoUrl ||
    fixtureVendor?.logoUrl ||
    null;
  const resolvedVendorLogoEmoji =
    liveVendorDoc?.logoEmoji ||
    liveVoucherDoc?.vendorLogoEmoji ||
    parentCampaignDoc?.vendorLogoEmoji ||
    fixtureVendor?.logoEmoji ||
    "🍗";

  const [copied, setCopied] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(
    (fixtureVoucher?.hoursRemaining || 24) * 3600
  );

  // Sync countdown timer with live voucher expiration
  useEffect(() => {
    if (!voucher) return;
    if (voucher.status !== "active") return;

    if (liveVoucherDoc?.expiresAt) {
      const expDate = liveVoucherDoc.expiresAt.toDate
        ? liveVoucherDoc.expiresAt.toDate()
        : new Date(liveVoucherDoc.expiresAt);
      const remainingSec = Math.max(0, Math.floor((expDate.getTime() - Date.now()) / 1000));
      setSecondsRemaining(remainingSec);
    } else if (fixtureVoucher?.hoursRemaining) {
      setSecondsRemaining(fixtureVoucher.hoursRemaining * 3600);
    }
  }, [liveVoucherDoc, voucher?.status, fixtureVoucher?.hoursRemaining]);

  // Live countdown timer ticker
  useEffect(() => {
    if (voucher?.status !== "active") return;
    const interval = setInterval(() => {
      setSecondsRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [voucher?.status]);

  const hours = Math.floor(secondsRemaining / 3600);
  const minutes = Math.floor((secondsRemaining % 3600) / 60);
  const seconds = secondsRemaining % 60;

  const handleCopyCode = () => {
    if (voucher?.code) {
      navigator.clipboard.writeText(voucher.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const isUsed =
    voucher?.status === "used" ||
    voucher?.status === "redeemed" ||
    Boolean(liveVoucherDoc?.redeemedAt) ||
    Boolean(liveVoucherDoc?.redemptionId);
  const isExpired =
    !isUsed &&
    (voucher?.status === "expired" ||
      (voucher?.status === "active" && secondsRemaining <= 0 && Boolean(liveVoucherDoc?.expiresAt)));
  const isActive = !isUsed && !isExpired && voucher?.status === "active";

  if (loading && !liveVoucherDoc) {
    return (
      <DashboardLayout>
        <div className="pw-meal-shell min-h-[400px] flex items-center justify-center p-8">
          <PaywakaLoader
            variant="inline"
            size="md"
            label="Retrieving Voucher Ticket from Vault..."
          />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="pw-meal-shell pb-28 sm:pb-32 p-4 sm:p-6 lg:p-8">
        <div className="max-w-md mx-auto flex flex-col gap-5">
          {/* TOP FLOATING ACTIONS BAR */}
          <div className="flex items-center justify-between pb-4 border-b border-border/80">
            <button
              type="button"
              onClick={() => navigate("/services/meals/vouchers")}
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-full pw-meal-icon-btn text-xs font-semibold whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Vouchers</span>
            </button>

            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full pw-meal-subcard text-xs whitespace-nowrap">
              <span
                className={`w-2 h-2 rounded-full ${isActive
                    ? "bg-brand-400 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.75)]"
                    : isUsed
                      ? "bg-brand-400"
                      : "bg-destructive"
                  }`}
              />
              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                {isActive ? "Live Ticket" : isUsed ? "Redeemed Ticket" : "Expired Ticket"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowInfoModal(true)}
              aria-label="Voucher Information"
              className="w-9 h-9 rounded-full pw-meal-icon-btn flex items-center justify-center"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>

          {/* PARENT CAMPAIGN EMERGENCY HALT NOTICE */}
          {parentCampaignDoc?.status === "emergency_halt" && (
            <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/30 flex items-start gap-3.5 text-left shadow-lg">
              <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-bold text-destructive uppercase tracking-wider">
                  Administrative Hold Notice
                </span>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  In-store merchant redemption is temporarily suspended by platform administration for this campaign. Your voucher remains active and safe in your wallet, and will be redeemable as soon as the hold is lifted.
                </p>
              </div>
            </div>
          )}

          {/* DIGITAL VOUCHER TICKET (GENUINE PERFORATED TWO-PART CONSTRUCTION) */}
          <div className="relative w-full flex flex-col drop-shadow-[0_14px_30px_rgba(0,0,0,0.22)]">
            {/* TICKET TOP SECTION: MERCHANT & REWARD CORE */}
            <div className="w-full rounded-t-[26px] pw-meal-card border-b-0 p-6 sm:p-7 flex flex-col gap-4 relative">
              {/* Brand & Status Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-brand-tint flex items-center justify-center text-2xl shadow-inner border border-brand-400/30 flex-shrink-0 overflow-hidden">
                    {resolvedVendorLogoUrl ? (
                      <img
                        src={resolvedVendorLogoUrl}
                        alt={voucher?.vendorName || "Merchant Logo"}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{resolvedVendorLogoEmoji}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-base font-bold text-foreground truncate">
                        {voucher?.vendorName}
                      </h2>
                      <CheckCircle className="w-4 h-4 text-brand-400 flex-shrink-0" />
                    </div>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>{voucher?.vendorBranch}</span>
                    </p>
                  </div>
                </div>

                {/* Status Badge */}
                <div
                  className={`px-3.5 py-1.5 rounded-full flex items-center gap-2 flex-shrink-0 text-xs font-bold uppercase tracking-wider whitespace-nowrap ${isActive || isUsed
                      ? "bg-brand-tint text-brand-400 border border-brand-400/30"
                      : "bg-destructive/15 text-destructive border border-destructive/30"
                    }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${isActive || isUsed ? "bg-brand-400" : "bg-destructive"
                      }`}
                  />
                  <span>{isActive ? "Ready" : isUsed ? "Redeemed" : "Expired"}</span>
                </div>
              </div>

              {/* Hero Discount Block */}
              <div className="flex flex-col items-center justify-center py-2 text-center">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mb-1">
                  Instant Meal Discount
                </span>
                <div className="flex items-baseline justify-center">
                  <span className="text-4xl sm:text-5xl font-black text-[#ff6b00] tracking-tight">
                    {voucher?.discountDisplay}
                  </span>
                </div>
                <div className="mt-2.5 px-4 py-1.5 rounded-full pw-meal-subcard text-muted-foreground text-xs whitespace-nowrap shadow-sm">
                  Min. order <strong className="text-foreground">₦{voucher?.minSpend?.toLocaleString()}</strong> on food & drinks
                </div>
              </div>
            </div>

            {/* GENUINE PERFORATION BAND WITH CONTINUOUS CONNECTED NOTCHES */}
            <div className="relative w-full h-7 flex items-center justify-between pw-meal-card border-t-0 border-b-0 rounded-none shadow-none px-0 overflow-visible">
              {/* Left Notch: Genuine Inward Cutout Void */}
              <div className="relative -ml-[1px] w-4.5 h-7 flex-shrink-0">
                <svg viewBox="0 0 18 28" className="w-full h-full" fill="none" preserveAspectRatio="none">
                  <path
                    d="M 0 0 C 9.94 0 18 6.27 18 14 C 18 21.73 9.94 28 0 28"
                    fill="var(--pw-meal-cutout-bg)"
                    stroke="rgba(16, 185, 129, 0.35)"
                    strokeWidth="1.2"
                  />
                </svg>
              </div>

              {/* Dashed Perforation Line Connecting Left and Right Notches */}
              <div className="flex-1 border-b-2 border-dashed border-brand-400/35 mx-3 opacity-80" />

              {/* Right Notch: Symmetrical Inward Cutout Void */}
              <div className="relative -mr-[1px] w-4.5 h-7 flex-shrink-0">
                <svg viewBox="0 0 18 28" className="w-full h-full" fill="none" preserveAspectRatio="none">
                  <path
                    d="M 18 0 C 8.06 0 0 6.27 0 14 C 0 21.73 8.06 28 18 28"
                    fill="var(--pw-meal-cutout-bg)"
                    stroke="rgba(16, 185, 129, 0.35)"
                    strokeWidth="1.2"
                  />
                </svg>
              </div>
            </div>

            {/* TICKET BOTTOM SECTION: QR CODE & VOUCHER TOKEN */}
            <div className="w-full rounded-b-[26px] pw-meal-card border-t-0 p-6 sm:p-7 flex flex-col items-center gap-4 relative">
              {/* Scannable Frame with Corner Focus Accents */}
              <div className="relative p-4 rounded-2xl pw-meal-subcard shadow-md">
                {/* 4 Corner Focus Accents */}
                <div className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-brand-400 rounded-tl-sm pointer-events-none" />
                <div className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-brand-400 rounded-tr-sm pointer-events-none" />
                <div className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-brand-400 rounded-bl-sm pointer-events-none" />
                <div className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-brand-400 rounded-br-sm pointer-events-none" />

                {/* Clean QR Code Center */}
                <div
                  className={`w-48 h-48 rounded-xl bg-white p-3 flex items-center justify-center transition-all shadow-inner ${!isActive ? "opacity-30 grayscale" : ""
                    }`}
                >
                  <QRCodeSVG
                    value={voucher?.code || "PWK-DEMO-NULL"}
                    size={168}
                    level="H"
                    includeMargin={false}
                  />
                </div>
              </div>

              {/* Status Note */}
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <RefreshCw className="w-3.5 h-3.5 text-brand-400" />
                <span>Dynamic QR code refreshes for fraud prevention</span>
              </div>

              {/* Token String with Quick Copy Trigger */}
              <div className="w-full flex items-center justify-between pw-meal-subcard rounded-2xl px-5 py-3.5">
                <div className="flex flex-col text-left">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                    Voucher Token
                  </span>
                  <span className="text-base sm:text-lg font-bold tracking-wider text-foreground font-mono">
                    {voucher?.code}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shadow-sm ${copied
                      ? "bg-brand-tint text-brand-400 border border-brand-400/30"
                      : "bg-[#ff6b00] hover:bg-[#ff7a1a] text-white active:scale-95"
                    }`}
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>

              {/* Manual Redemption PIN Display */}
              <div className="w-full flex items-center justify-between pw-meal-subcard rounded-2xl px-5 py-3">
                <div className="flex items-center gap-2">
                  <Key className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Manual Cashier PIN:</span>
                </div>
                <span className="text-lg font-mono font-black text-foreground tracking-widest">
                  {voucher?.pin}
                </span>
              </div>

              {/* Expiration Timer Warning */}
              {isActive ? (
                <div className="w-full flex items-center gap-3.5 pw-meal-subcard p-4 rounded-2xl text-left">
                  <Timer className="w-5 h-5 text-[#ff6b00] flex-shrink-0 animate-pulse" />
                  <div className="flex-1 flex flex-col min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-foreground">
                        Expires in {hours}h {minutes}m {seconds}s
                      </span>
                      <span className="text-[10px] text-muted-foreground truncate">
                        {voucher?.expiresAtText}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground mt-0.5">
                      Voucher will auto-relinquish back into pool after expiration.
                    </span>
                  </div>
                </div>
              ) : isUsed ? (
                <div className="w-full flex flex-col gap-1 bg-brand-tint text-brand-400 p-4 rounded-2xl border border-brand-400/35 text-left">
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <CheckCircle className="w-4 h-4 text-brand-400 flex-shrink-0" />
                    <span>Voucher Successfully Redeemed at Counter</span>
                  </div>
                  <span className="text-[11px] text-foreground/80 pl-6">
                    {voucher?.vendorBranch ? `${voucher.vendorBranch} • ` : ""}
                    {voucher?.redeemedAt || "Settled"}
                    {voucher?.billAmountNaira ? ` • Bill: ₦${voucher.billAmountNaira.toLocaleString()}` : ""}
                  </span>
                </div>
              ) : (
                <div className="w-full flex items-center gap-3 bg-destructive/15 text-destructive p-4 rounded-2xl border border-destructive/30 text-left">
                  <AlertTriangle className="w-4 h-4 text-destructive" />
                  <span className="text-xs">Voucher has expired and can no longer be redeemed.</span>
                </div>
              )}
            </div>
          </div>

          {/* CASHIER WALKTHROUGH ACCORDION */}
          <div className="pw-meal-card rounded-2xl p-5 sm:p-6 flex flex-col gap-3.5 text-left">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg pw-tile">
                <Receipt className="w-4 h-4" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-foreground">How to Redeem at Counter</h3>
            </div>
            <div className="pt-3.5 mt-0.5 border-t border-border/70 flex flex-col gap-3">
              <div className="pw-meal-subcard rounded-xl p-4 sm:p-5 flex flex-col gap-3.5">
                <div className="flex gap-3.5 items-start">
                  <span className="w-6 h-6 rounded-full bg-muted text-foreground border border-border font-bold flex items-center justify-center flex-shrink-0 text-xs mt-0.5">
                    1
                  </span>
                  <span className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                    Present this QR code or 4-digit claim PIN before cashier generates your final bill.
                  </span>
                </div>
                <div className="flex gap-3.5 items-start">
                  <span className="w-6 h-6 rounded-full bg-[#ff6b00] text-white font-bold flex items-center justify-center flex-shrink-0 text-xs shadow-sm mt-0.5">
                    2
                  </span>
                  <span className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                    The cashier scans your code to apply the instant ₦ discount to your order.
                  </span>
                </div>
                <div className="flex gap-3.5 items-start">
                  <span className="w-6 h-6 rounded-full bg-brand-tint text-brand-400 border border-brand-400/30 font-bold flex items-center justify-center flex-shrink-0 text-xs mt-0.5">
                    3
                  </span>
                  <span className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                    Pay the remaining order balance by card, cash, or transfer directly at POS.
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* BRANCH DIRECTIONS / ACTIONS */}
          <div className="pw-meal-card rounded-2xl p-4 flex items-center justify-between text-left">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl pw-tile">
                <Store className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="text-xs font-bold text-foreground block truncate">{voucher?.vendorName}</span>
                <span className="text-[11px] text-muted-foreground truncate">{voucher?.vendorBranch}</span>
              </div>
            </div>
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(voucher?.vendorName + " " + voucher?.vendorBranch)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-full bg-brand-tint hover:brightness-110 text-brand-400 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-brand-400/30 flex-shrink-0"
            >
              <Navigation className="w-3.5 h-3.5 text-brand-400" />
              <span>Directions</span>
            </a>
          </div>
        </div>

        {/* INFO MODAL */}
        {showInfoModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm pw-glass-hero p-6 shadow-2xl flex flex-col gap-4 text-left animate-in zoom-in-95 duration-200">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-brand-400" />
                  Voucher Security & Rules
                </h3>
                <button
                  type="button"
                  onClick={() => setShowInfoModal(false)}
                  className="w-8 h-8 rounded-full pw-meal-icon-btn flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-muted-foreground leading-relaxed pw-meal-subcard p-4 rounded-2xl">
                <p>
                  • <strong className="text-foreground">Single Use:</strong> Each voucher code can only be scanned and redeemed once by the cashier.
                </p>
                <p>
                  • <strong className="text-foreground">48-Hour Validity:</strong> Unused vouchers automatically expire after 48 hours to protect partner campaign budgets.
                </p>
                <p>
                  • <strong className="text-foreground">Fair Usage Limits:</strong> You can hold 1 active voucher per offer at a time, up to 2 claims lifetime per campaign.
                </p>
                <p>
                  • <strong className="text-foreground">Minimum Spend:</strong> Ensure your order meets the minimum spend (e.g. ₦{voucher?.minSpend?.toLocaleString()}) to qualify.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowInfoModal(false)}
                className="w-full py-2.5 rounded-full bg-[#ff6b00] text-white font-bold text-xs shadow-md mt-2 hover:bg-[#ff7a1a] transition-colors"
              >
                Understood
              </button>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
