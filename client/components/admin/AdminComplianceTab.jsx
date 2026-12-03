import React, { useEffect, useState } from "react";
import { getDownloadURL, ref } from "firebase/storage";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminAuth } from "@/components/AdminRoute";
import useCloudfunc from "@/components/useCloudfunc";
import { storage } from "@/firebaseConfig";
import { toast } from "sonner";

const UPGRADE_FILTERS = [
  { id: "pending_review", label: "Pending Review" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
];

const FLAG_STATUS_FILTERS = [
  { id: "open", label: "Open Flags" },
  { id: "closed", label: "Closed Flags" },
  { id: "all", label: "All Flags" },
];

const FLAG_TYPE_FILTERS = [
  { id: "all", label: "All Types" },
  { id: "SANCTIONS_MATCH", label: "Sanctions Match" },
  { id: "SANCTIONS_POSSIBLE_MATCH", label: "Sanctions Possible" },
  { id: "TAKEOVER_SIGNAL", label: "Takeover Signal" },
  { id: "PASS_THROUGH", label: "Pass-Through" },
  { id: "LINKED_ACCOUNTS", label: "Linked Accounts" },
];

export default function AdminComplianceTab() {
  const { hasPermission } = useAdminAuth();
  const {
    adminListKycUpgradeRequests,
    adminReviewKycUpgrade,
    adminListComplianceFlags,
    adminCloseComplianceFlag,
    adminSetUserRestrictions,
  } = useCloudfunc();

  const canManageCompliance = hasPermission("compliance:manage");
  const canLockOutgoing = hasPermission("user:freeze") || canManageCompliance;

  const [section, setSection] = useState("flags"); // "flags" | "upgrades"

  // Upgrade Queue State
  const [statusFilter, setStatusFilter] = useState("pending_review");
  const [requests, setRequests] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loadingUpgrades, setLoadingUpgrades] = useState(true);
  const [reviewNotes, setReviewNotes] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const [openingDocPath, setOpeningDocPath] = useState("");

  // AML & Sanctions Flags State
  const [flagStatusFilter, setFlagStatusFilter] = useState("open");
  const [flagTypeFilter, setFlagTypeFilter] = useState("all");
  const [flags, setFlags] = useState([]);
  const [openFlagsCount, setOpenFlagsCount] = useState(0);
  const [loadingFlags, setLoadingFlags] = useState(true);
  const [flagNotes, setFlagNotes] = useState({});
  const [busyFlagId, setBusyFlagId] = useState(null);

  const loadFlags = async (sFilter = flagStatusFilter, tFilter = flagTypeFilter) => {
    setLoadingFlags(true);
    try {
      const res = await adminListComplianceFlags({
        statusFilter: sFilter,
        typeFilter: tFilter,
        limitCount: 150,
      });
      setFlags(Array.isArray(res?.flags) ? res.flags : []);
      setOpenFlagsCount(Number(res?.openCount || 0));
    } catch (err) {
      toast.error(err?.message || "Could not load compliance monitoring flags.");
    } finally {
      setLoadingFlags(false);
    }
  };

  const loadQueue = async (filter = statusFilter) => {
    setLoadingUpgrades(true);
    try {
      const res = await adminListKycUpgradeRequests({ statusFilter: filter, limitCount: 100 });
      setRequests(Array.isArray(res?.requests) ? res.requests : []);
      setPendingCount(Number(res?.pendingCount || 0));
    } catch (err) {
      toast.error(err?.message || "Could not load KYC upgrade queue.");
    } finally {
      setLoadingUpgrades(false);
    }
  };

  useEffect(() => {
    loadFlags(flagStatusFilter, flagTypeFilter);
  }, [flagStatusFilter, flagTypeFilter]);

  useEffect(() => {
    loadQueue(statusFilter);
  }, [statusFilter]);

  const handleOpenDocument = async (storagePath) => {
    if (!storagePath || openingDocPath) return;
    setOpeningDocPath(storagePath);
    try {
      const url = await getDownloadURL(ref(storage, storagePath));
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err?.message || "Failed to generate document access link.");
    } finally {
      setOpeningDocPath("");
    }
  };

  const handleReview = async (requestId, decision) => {
    const note = String(reviewNotes[requestId] || "").trim();
    if (note.length < 3) {
      toast.error("Please enter a short Compliance review note (at least 3 characters).");
      return;
    }

    setSubmittingId(requestId);
    try {
      const res = await adminReviewKycUpgrade({ requestId, decision, note });
      toast.success(
        decision === "approve"
          ? `Approved Tier ${res?.targetTier || ""} upgrade (Flutterwave sync: ${res?.flutterwaveSyncStatus || "pending"}).`
          : "KYC upgrade request rejected and user notified.",
      );
      await loadQueue(statusFilter);
    } catch (err) {
      toast.error(err?.message || "Failed to submit KYC review decision.");
    } finally {
      setSubmittingId(null);
    }
  };

  const handleCloseFlag = async (flagId) => {
    const note = String(flagNotes[flagId] || "").trim();
    if (note.length < 3) {
      toast.error("A closing review note (at least 3 characters) is required.");
      return;
    }
    setBusyFlagId(flagId);
    try {
      await adminCloseComplianceFlag({ flagId, note });
      toast.success("Compliance flag closed and logged to audit trail.");
      await loadFlags(flagStatusFilter, flagTypeFilter);
    } catch (err) {
      toast.error(err?.message || "Failed to close compliance flag.");
    } finally {
      setBusyFlagId(null);
    }
  };

  const handleLockOutgoing = async (flag) => {
    if (!flag?.uid) return;
    const note =
      String(flagNotes[flag.flagId || flag.id] || "").trim() ||
      `Outgoing locked from Compliance flag ${flag.type} (${flag.flagId || flag.id})`;
    setBusyFlagId(flag.flagId || flag.id);
    try {
      await adminSetUserRestrictions({
        targetUid: flag.uid,
        withdrawalsLocked: true,
        reason: note,
      });
      toast.success(`Outgoing transactions locked for ${flag.userDisplayName || flag.uid}.`);
    } catch (err) {
      toast.error(err?.message || "Could not lock user outgoing transactions.");
    } finally {
      setBusyFlagId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-foreground flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-brand-400" />
            <span>Compliance Operations &amp; AML Monitoring</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {openFlagsCount} open AML/sanctions {openFlagsCount === 1 ? "flag" : "flags"} ·{" "}
            {pendingCount} pending Tier 2/3 {pendingCount === 1 ? "upgrade" : "upgrades"}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => (section === "flags" ? loadFlags() : loadQueue())}
          disabled={section === "flags" ? loadingFlags : loadingUpgrades}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              (section === "flags" ? loadingFlags : loadingUpgrades) ? "animate-spin" : ""
            }`}
          />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Section Switcher */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setSection("flags")}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1.5 ${
            section === "flags"
              ? "bg-brand-tint border-brand-400/40 text-brand-400"
              : "bg-card border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          <span>AML &amp; Sanctions Flags ({openFlagsCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setSection("upgrades")}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1.5 ${
            section === "upgrades"
              ? "bg-brand-tint border-brand-400/40 text-brand-400"
              : "bg-card border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Tier 2 / 3 Upgrades ({pendingCount})</span>
        </button>
      </div>

      {section === "flags" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {FLAG_STATUS_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFlagStatusFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                    flagStatusFilter === f.id
                      ? "bg-brand-tint border-brand-400/40 text-brand-400"
                      : "bg-card border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <select
              value={flagTypeFilter}
              onChange={(e) => setFlagTypeFilter(e.target.value)}
              className="h-8 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground"
            >
              {FLAG_TYPE_FILTERS.map((tf) => (
                <option key={tf.id} value={tf.id}>
                  {tf.label}
                </option>
              ))}
            </select>
          </div>

          {loadingFlags ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-brand-400 mx-auto" />
            </div>
          ) : flags.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-xs text-muted-foreground">
              No compliance flags match this filter.
            </div>
          ) : (
            <div className="space-y-3.5">
              {flags.map((flag) => {
                const fid = flag.flagId || flag.id;
                const isOpen = flag.status === "open";
                const severityClass =
                  flag.severity === "P0"
                    ? "bg-rose-500/15 border-rose-500/35 text-rose-400"
                    : flag.severity === "P1"
                      ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                      : "bg-muted border-border text-muted-foreground";

                return (
                  <div
                    key={fid}
                    className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${severityClass}`}>
                            {flag.severity || "P1"}
                          </span>
                          <span className="text-sm font-extrabold text-foreground">
                            {flag.type}
                          </span>
                          {flag.hasWithdrawalNameMismatch && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-[10px] font-bold text-rose-300">
                              Withdrawal Name Mismatch Context
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          User: <strong className="text-foreground">{flag.userDisplayName || flag.uid}</strong> ({flag.userEmail || "—"}) · UID:{" "}
                          <code className="text-[11px]">{flag.uid}</code>
                        </p>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                          isOpen
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-400"
                        }`}
                      >
                        {isOpen ? <Clock className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                        {flag.status}
                      </span>
                    </div>

                    {flag.details && (
                      <div className="rounded-lg bg-muted/40 p-2.5 text-[11px] text-muted-foreground font-mono break-all">
                        {JSON.stringify(flag.details)}
                      </div>
                    )}

                    {flag.closeNote && (
                      <p className="text-xs text-muted-foreground bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-2.5">
                        Close note: <span className="text-foreground font-semibold">{flag.closeNote}</span>
                      </p>
                    )}

                    {isOpen && (canManageCompliance || canLockOutgoing) && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                        <Input
                          placeholder="Required note before closing (or lock reason)..."
                          value={flagNotes[fid] || ""}
                          onChange={(e) =>
                            setFlagNotes((prev) => ({ ...prev, [fid]: e.target.value }))
                          }
                          className="flex-1 h-9 text-xs"
                        />
                        <div className="flex gap-2 shrink-0">
                          {canLockOutgoing && (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              disabled={busyFlagId === fid}
                              onClick={() => handleLockOutgoing(flag)}
                              className="h-9 text-xs font-bold"
                            >
                              <Lock className="h-3.5 w-3.5" />
                              <span>Lock Outgoing</span>
                            </Button>
                          )}
                          {canManageCompliance && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyFlagId === fid}
                              onClick={() => handleCloseFlag(fid)}
                              className="h-9 text-xs font-bold"
                            >
                              Close Flag
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {UPGRADE_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  statusFilter === f.id
                    ? "bg-brand-tint border-brand-400/40 text-brand-400"
                    : "bg-card border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {f.label}
                {f.id === "pending_review" && pendingCount > 0 ? ` (${pendingCount})` : ""}
              </button>
            ))}
          </div>

          {loadingUpgrades ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-brand-400 mx-auto" />
            </div>
          ) : requests.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-xs text-muted-foreground">
              No KYC upgrade requests found for &quot;{statusFilter.replace(/_/g, " ")}&quot;.
            </div>
          ) : (
            <div className="space-y-4">
              {requests.map((req) => {
                const docEntries = Object.entries(req.documents || {}).filter(([, p]) => Boolean(p));
                const isPending = req.status === "pending_review";
                return (
                  <div
                    key={req.requestId}
                    className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-foreground">
                            {req.userDisplayName || req.uid}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-brand-tint border border-brand-400/25 text-[10px] font-bold text-brand-400">
                            Tier {req.currentTier} → Tier {req.targetTier}
                          </span>
                          {req.duplicateNinDetected && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-[10px] font-bold text-rose-400 flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Duplicate NIN Hash
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {req.userEmail} · UID: <code className="text-[11px]">{req.uid}</code> · ID: {req.govIdType} · NIN: {req.ninMaskedLast4 || "—"}
                        </p>
                      </div>

                      <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                            req.status === "approved"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : req.status === "rejected"
                                ? "bg-rose-500/15 text-rose-400"
                                : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {req.status === "approved" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : req.status === "rejected" ? (
                            <XCircle className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {req.status.replace(/_/g, " ")}
                        </span>
                        {req.flutterwaveSyncStatus && req.flutterwaveSyncStatus !== "not_started" && (
                          <span className="text-[10px] text-amber-300 font-semibold">
                            FLW Sync: {req.flutterwaveSyncStatus}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {docEntries.map(([docKey, path]) => (
                        <Button
                          key={docKey}
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={openingDocPath === path}
                          onClick={() => handleOpenDocument(path)}
                          className="text-xs h-8"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>{docKey.replace(/([A-Z])/g, " $1").replace(/Path$/, "").trim()}</span>
                        </Button>
                      ))}
                    </div>

                    {req.reviewNote && (
                      <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg p-2.5">
                        Review Note: <span className="text-foreground font-semibold">{req.reviewNote}</span>
                      </p>
                    )}

                    {isPending && canManageCompliance && (
                      <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-border">
                        <Input
                          placeholder="Mandatory compliance review note..."
                          value={reviewNotes[req.requestId] || ""}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({
                              ...prev,
                              [req.requestId]: e.target.value,
                            }))
                          }
                          className="flex-1 h-9 text-xs"
                        />
                        <div className="flex gap-2 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            disabled={submittingId === req.requestId}
                            onClick={() => handleReview(req.requestId, "approve")}
                            className="h-9 text-xs font-bold"
                          >
                            Approve Tier {req.targetTier}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={submittingId === req.requestId}
                            onClick={() => handleReview(req.requestId, "reject")}
                            className="h-9 text-xs font-bold"
                          >
                            Reject
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
