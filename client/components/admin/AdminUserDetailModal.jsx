import React, { useEffect, useState } from "react";
import {
  Flame,
  KeyRound,
  Lock,
  ShieldAlert,
  Sparkles,
  Unlock,
  UserCheck,
  UserX,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import useCloudfunc from "@/components/useCloudfunc";
import { useAdminAuth } from "@/components/AdminRoute";
import { getAdminRoleLabel } from "@shared/adminRoles";
import { getKycTierLabel } from "@shared/kycTiers";

export default function AdminUserDetailModal({ user, onClose, onMutated }) {
  const { hasPermission } = useAdminAuth();
  const { adminGetUserDetail, adminSetUserRestrictions } = useCloudfunc();

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("profile");
  const [reason, setReason] = useState("");
  const [acting, setActing] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const loadDetail = async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await adminGetUserDetail({ targetUid: user.id });
      if (res?.status === "success") {
        setDetail(res);
      }
    } catch (err) {
      console.warn("Could not load full user detail:", err?.message || err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setAvatarFailed(false);
    setTab("profile");
    setReason("");
    loadDetail();
  }, [user?.id]);

  const u = detail?.user || user || {};
  const initials = String(u.name || "U")
    .split(" ")
    .filter(Boolean)
    .map((x) => x[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleRestriction = async (action) => {
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      toast.warning("Enter a brief audit reason (min 3 characters) first.");
      return;
    }
    setActing(true);
    try {
      await adminSetUserRestrictions({
        targetUid: u.id,
        action,
        reason: cleanReason,
      });
      toast.success(`Action "${action.replace(/_/g, " ")}" applied and logged.`);
      setReason("");
      await loadDetail();
      if (typeof onMutated === "function") await onMutated();
    } catch (err) {
      toast.error(err?.message || "Could not apply restriction.");
    } finally {
      setActing(false);
    }
  };

  const canFreeze = hasPermission("user:freeze");
  const canSuspend = hasPermission("user:suspend");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-border bg-card shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-border bg-panel">
          <div className="flex items-center gap-3 min-w-0">
            {u.avatarUrl && !avatarFailed ? (
              <img
                src={u.avatarUrl}
                alt={u.name}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-11 w-11 rounded-full object-cover border border-border shrink-0"
              />
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-tint text-sm font-bold text-brand-400 border border-brand-400/25 shrink-0">
                {initials}
              </span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-foreground truncate">
                  {u.name}
                </h3>
                {u.adminRole && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-tint text-brand-400 border border-brand-400/25">
                    {getAdminRoleLabel(u.adminRole)}
                  </span>
                )}
                {u.withdrawalsLocked && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 border border-amber-500/30">
                    <Lock size={10} /> Locked
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground font-mono truncate">
                {u.email} • UID: {u.id}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
            aria-label="Close user inspector"
          >
            <X size={18} />
          </button>
        </div>

        {/* Account Value Snapshot Cards */}
        <div className="grid grid-cols-3 gap-3 px-6 py-3.5 border-b border-border bg-background/50">
          <div className="rounded-lg border border-border bg-card p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <Wallet size={11} /> Wallet
            </p>
            <p className="pw-num text-sm sm:text-base font-extrabold text-foreground mt-0.5">
              ₦{Number(u.walletBalance || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <Sparkles size={11} className="text-emerald-500" /> Cashback
            </p>
            <p className="pw-num text-sm sm:text-base font-extrabold text-emerald-500 mt-0.5">
              ₦{Number(u.cashbackBalance || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <Flame size={11} className="text-amber-500" /> Points &amp; Streak
            </p>
            <p className="pw-num text-sm sm:text-base font-extrabold text-amber-500 mt-0.5">
              {Number(u.points || 0).toLocaleString()} pts{" "}
              <span className="text-[11px] font-semibold text-muted-foreground">
                ({Number(u.streak || 0)}d)
              </span>
            </p>
          </div>
        </div>

        {/* Drilldown Tabs */}
        <div className="flex items-center gap-1 px-6 pt-3 border-b border-border">
          {[
            { id: "profile", label: "Profile & Security" },
            { id: "transactions", label: `Transactions (${detail?.recentTransactions?.length || 0})` },
            { id: "ledgers", label: "Points & Cashback" },
            { id: "disputes", label: `Disputes (${detail?.recentDisputes?.length || 0})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${tab === t.id
                  ? "border-brand-400 text-brand-400"
                  : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {tab === "profile" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ["Phone Number", u.phone || "—"],
                  ["KYC Tier", getKycTierLabel(u.kycTier)],
                  ["Referrals Count", String(u.referralsCount ?? 0)],
                  ["2FA Security", u.twoFactorEnabled ? "Enabled (TOTP)" : "Not Enabled"],
                  [
                    "Virtual NUBAN",
                    u.accountNumber && u.accountNumber !== "—"
                      ? `${u.bankName ? `${u.bankName} — ` : ""}${u.accountNumber}`
                      : "Not provisioned",
                  ],
                  ["Account Status", u.status || "Active"],
                  ["Joined Date", u.joined || "—"],
                  [
                    "Last Login",
                    u.lastLoginIso ? new Date(u.lastLoginIso).toLocaleString("en-NG") : "—",
                  ],
                ].map(([label, val]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border bg-panel"
                  >
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-semibold text-foreground text-right flex items-center gap-1">
                      {label === "2FA Security" && u.twoFactorEnabled && (
                        <KeyRound size={12} className="text-emerald-500" />
                      )}
                      {val}
                    </span>
                  </div>
                ))}
              </div>

              {u.withdrawalsLocked && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 flex items-start gap-2.5">
                  <ShieldAlert size={16} className="text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-amber-500">
                      Outgoing Transfers &amp; Purchases Locked
                    </p>
                    <p className="text-muted-foreground mt-0.5">
                      Reason: {u.withdrawalsLockedReason || "Security lock active"}
                    </p>
                  </div>
                </div>
              )}

              {/* Audited Compliance Actions */}
              {(canFreeze || canSuspend) && (
                <div className="rounded-xl border border-border bg-panel p-4 space-y-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Audited Compliance Controls
                  </p>
                  <input
                    type="text"
                    maxLength={240}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Enter mandatory audit reason (e.g. Verified identity after account lock)..."
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-400"
                  />
                  <div className="flex flex-wrap gap-2">
                    {canFreeze && (
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() =>
                          handleRestriction(
                            u.withdrawalsLocked ? "unlock_withdrawals" : "lock_withdrawals",
                          )
                        }
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-500 font-bold hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        {u.withdrawalsLocked ? <Unlock size={13} /> : <Lock size={13} />}
                        {u.withdrawalsLocked ? "Unlock Withdrawals" : "Lock Withdrawals"}
                      </button>
                    )}

                    {canSuspend && (
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() =>
                          handleRestriction(
                            u.status === "Suspended" ? "reactivate" : "suspend",
                          )
                        }
                        className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg font-bold disabled:opacity-50 ${u.status === "Suspended"
                            ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
                            : "border border-destructive/35 bg-destructive/10 text-destructive hover:bg-destructive/20"
                          }`}
                      >
                        {u.status === "Suspended" ? <UserCheck size={13} /> : <UserX size={13} />}
                        {u.status === "Suspended" ? "Reactivate Account" : "Suspend Account"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "transactions" && (
            loading ? (
              <p className="text-muted-foreground py-6 text-center">Loading transactions...</p>
            ) : (detail?.recentTransactions || []).length === 0 ? (
              <p className="text-muted-foreground py-6 text-center">No transactions found.</p>
            ) : (
              <div className="space-y-2">
                {detail.recentTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border bg-panel"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">{tx.category}</p>
                      <p className="text-[11px] font-mono text-muted-foreground truncate">
                        {tx.reference}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="pw-num font-bold text-foreground">
                        ₦{Number(tx.amount || 0).toLocaleString("en-NG")}
                      </p>
                      <p className="text-[10px] text-muted-foreground">{tx.status}</p>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === "ledgers" && (
            loading ? (
              <p className="text-muted-foreground py-6 text-center">Loading reward ledgers...</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="font-bold text-foreground">Recent Cashback Ledger</p>
                  {(detail?.recentCashbackLedger || []).length === 0 ? (
                    <p className="text-muted-foreground">No cashback entries.</p>
                  ) : (
                    detail.recentCashbackLedger.map((entry) => (
                      <div key={entry.id} className="p-2.5 rounded-lg border border-border bg-panel flex justify-between">
                        <span className="truncate">{entry.type || entry.category || entry.id}</span>
                        <span className="pw-num font-bold text-emerald-500">
                          ₦{Number(entry.amountNaira ?? entry.amount ?? 0).toLocaleString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <p className="font-bold text-foreground">Recent Points Ledger</p>
                  {(detail?.recentPointsLedger || []).length === 0 ? (
                    <p className="text-muted-foreground">No points entries.</p>
                  ) : (
                    detail.recentPointsLedger.map((entry) => (
                      <div key={entry.id} className="p-2.5 rounded-lg border border-border bg-panel flex justify-between">
                        <span className="truncate">{entry.reason || entry.type || entry.id}</span>
                        <span className="pw-num font-bold text-amber-500">
                          +{Number(entry.points || 0)} pts
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          )}

          {tab === "disputes" && (
            loading ? (
              <p className="text-muted-foreground py-6 text-center">Loading disputes...</p>
            ) : (detail?.recentDisputes || []).length === 0 ? (
              <p className="text-muted-foreground py-6 text-center">No Padi disputes for this user.</p>
            ) : (
              <div className="space-y-2">
                {detail.recentDisputes.map((d) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-lg border border-border bg-panel flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-foreground">{d.category}</p>
                      <p className="text-[11px] font-mono text-muted-foreground">{d.id}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-border bg-card">
                        {d.priority} • {d.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
