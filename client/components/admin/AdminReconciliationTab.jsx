import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import useCloudfunc from "@/components/useCloudfunc";
import { useAdminAuth } from "@/components/AdminRoute";

const QUEUE_TABS = [
  { id: "owedRefunds", label: "Owed Refunds" },
  { id: "manualReviewQueue", label: "Manual Review" },
  { id: "reconciliationAlerts", label: "Reconciliation Alerts" },
  { id: "systemFailedPayouts", label: "Failed Payouts" },
  { id: "pendingClubkonnectOrders", label: "Pending Bills" },
  { id: "pendingSettlements", label: "Pending PSA Sweeps" },
];

export default function AdminReconciliationTab() {
  const { hasPermission } = useAdminAuth();
  const { adminGetReconciliationQueue, adminTriggerDailySettlement } = useCloudfunc();

  const [loading, setLoading] = useState(true);
  const [settling, setSettling] = useState(false);
  const [activeQueue, setActiveQueue] = useState("owedRefunds");
  const [counts, setCounts] = useState({
    pendingOwedRefunds: 0,
    totalOwedRefunds: 0,
    manualReviewQueue: 0,
    reconciliationAlerts: 0,
    systemFailedPayouts: 0,
    pendingClubkonnectOrders: 0,
    pendingSettlements: 0,
  });
  const [queues, setQueues] = useState({});

  const loadQueues = async () => {
    setLoading(true);
    try {
      const res = await adminGetReconciliationQueue();
      if (res?.status === "success") {
        setCounts(res.counts || {});
        setQueues(res.queues || {});
      }
    } catch (err) {
      toast.error(err?.message || "Failed to load reconciliation queues.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueues();
  }, []);

  const handleTriggerSettlement = async () => {
    if (!hasPermission("settlement:run")) {
      toast.error("Your role does not have PSA sweep execution permission.");
      return;
    }
    setSettling(true);
    try {
      const res = await adminTriggerDailySettlement();
      toast.success(
        res?.message || "Internal PSA treasury sweep batch completed.",
      );
      await loadQueues();
    } catch (err) {
      toast.error(err?.message || "Failed to execute PSA treasury sweep.");
    } finally {
      setSettling(false);
    }
  };

  const rows = Array.isArray(queues[activeQueue]) ? queues[activeQueue] : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Reconciliation &amp; Exception Operations
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Monitor owed refunds, provider reconciliation alerts, failed payouts, and internal Flutterwave PSA treasury sweeps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadQueues}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh Queues
          </button>

          {hasPermission("settlement:run") && (
            <button
              type="button"
              onClick={handleTriggerSettlement}
              disabled={settling}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-brand-500 text-xs font-bold text-brand-500-foreground hover:brightness-110 shadow-sm disabled:opacity-50"
            >
              <Zap size={14} />
              {settling ? "Running PSA Sweep..." : "Trigger PSA Treasury Sweep"}
            </button>
          )}
        </div>
      </div>

      {/* Queue Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Pending Owed Refunds
            </span>
            <ShieldAlert size={16} className="text-amber-500" />
          </div>
          <p className="pw-num text-2xl font-bold text-foreground mt-1.5">
            {counts.pendingOwedRefunds || 0}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {counts.totalOwedRefunds || 0} total refund records
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Manual Review Queue
            </span>
            <Clock size={16} className="text-brand-400" />
          </div>
          <p className="pw-num text-2xl font-bold text-foreground mt-1.5">
            {counts.manualReviewQueue || 0}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Orders awaiting ops verification
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Reconciliation Alerts
            </span>
            <AlertTriangle size={16} className="text-rose-500" />
          </div>
          <p className="pw-num text-2xl font-bold text-foreground mt-1.5">
            {counts.reconciliationAlerts || 0}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {counts.systemFailedPayouts || 0} failed payouts logged
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Pending Sweeps &amp; Bills
            </span>
            <Activity size={16} className="text-emerald-500" />
          </div>
          <p className="pw-num text-2xl font-bold text-foreground mt-1.5">
            {(counts.pendingClubkonnectOrders || 0) + (counts.pendingSettlements || 0)}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {counts.pendingClubkonnectOrders || 0} bills • {counts.pendingSettlements || 0} PSA sweeps
          </p>
        </div>
      </div>

      {/* Queue Switcher */}
      <div className="flex flex-wrap gap-1.5">
        {QUEUE_TABS.map((qt) => {
          const active = activeQueue === qt.id;
          const count = Array.isArray(queues[qt.id]) ? queues[qt.id].length : 0;
          return (
            <button
              key={qt.id}
              type="button"
              onClick={() => setActiveQueue(qt.id)}
              className={`px-3 py-1.5 rounded-pill text-xs font-semibold border transition-colors ${
                active
                  ? "bg-brand-tint border-brand-400 text-brand-400"
                  : "bg-card border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {qt.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Queue Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-muted-foreground">
            Loading exception queues...
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center">
            <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500/60 mb-2" />
            <p className="text-xs font-semibold text-foreground">Queue is clear</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Zero open items in this queue right now.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-border bg-panel text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Document / Reference</th>
                  <th className="px-4 py-3">User / Actor</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Details / Reason</th>
                  <th className="px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 font-mono text-[11px] font-semibold text-foreground">
                      {r.txnId || r.tx_ref || r.reference || r.id}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground font-mono text-[11px]">
                      {r.uid || r.userId || r.actor || "—"}
                    </td>
                    <td className="px-4 py-3 pw-num font-bold text-foreground">
                      {r.amountNaira !== undefined || r.amount !== undefined
                        ? `₦${Number(r.amountNaira ?? r.amount ?? 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold border border-border bg-panel text-foreground">
                        {r.status || "OPEN"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground max-w-xs truncate">
                      {r.reason || r.error || r.message || r.failureReason || r.category || "—"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {r.updatedAtIso || r.createdAtIso
                        ? new Date(r.updatedAtIso || r.createdAtIso).toLocaleString("en-NG")
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
