import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Unlock,
  XCircle,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ReceiptStatusPill } from "@/components/receipts/ReceiptParts";
import PadiBadge from "@/components/padi/PadiBadge";
import AdminLayout from "@/components/admin/AdminLayout";
import { useAdminAuth } from "@/components/AdminRoute";
import useCloudfunc from "@/components/useCloudfunc";
import { ASSISTANT_NAME } from "@/lib/padiConfig";
import { formatNaira } from "@/lib/format";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const FEEDBACK_STATUS_OPTIONS = ["new", "reviewed", "planned", "shipped", "wont_do"];

export default function AdminDisputes() {
  const {
    adminListDisputes,
    adminResolveDispute,
    adminListFeedback,
    adminUpdateFeedbackStatus,
  } = useCloudfunc();

  const [disputes, setDisputes] = useState([]);
  const [statusFilter, setStatusFilter] = useState("escalated");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [selectedDispute, setSelectedDispute] = useState(null);
  const [adminNote, setAdminNote] = useState("");
  const [loadingDisputes, setLoadingDisputes] = useState(true);
  const [acting, setActing] = useState(false);

  const [feedbackItems, setFeedbackItems] = useState([]);
  const [loadingFeedback, setLoadingFeedback] = useState(true);
  const [updatingTheme, setUpdatingTheme] = useState(null);

  const loadDisputes = async (filter = statusFilter) => {
    setLoadingDisputes(true);
    try {
      const res = await adminListDisputes({ statusFilter: filter, limitCount: 60 });
      const items = res?.items || [];
      setDisputes(items);
      if (items.length > 0 && !selectedDispute) {
        setSelectedDispute(items[0]);
      }
    } catch (err) {
      toast.error(err?.message || "Failed to load disputes");
    } finally {
      setLoadingDisputes(false);
    }
  };

  const loadFeedback = async () => {
    setLoadingFeedback(true);
    try {
      const res = await adminListFeedback({ limitCount: 200 });
      setFeedbackItems(res?.items || []);
    } catch (err) {
      toast.error(err?.message || "Failed to load feedback");
    } finally {
      setLoadingFeedback(false);
    }
  };

  useEffect(() => {
    loadDisputes(statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    loadFeedback();
  }, []);

  const visibleDisputes = useMemo(() => {
    if (priorityFilter === "all") return disputes;
    return disputes.filter((d) => d.priority === priorityFilter);
  }, [disputes, priorityFilter]);

  const groupedFeedback = useMemo(() => {
    const groups = new Map();
    feedbackItems.forEach((item) => {
      const tk = item?.classifier?.themeKey || "general_feedback";
      if (!groups.has(tk)) {
        groups.set(tk, {
          themeKey: tk,
          summary: item?.classifier?.summary || tk.replace(/_/g, " "),
          status: item.status || "new",
          items: [],
        });
      }
      groups.get(tk).items.push(item);
    });
    return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
  }, [feedbackItems]);

  const handleResolveAction = async ({ outcome, issueRefund = false, unlockAccount = false }) => {
    if (!selectedDispute || acting) return;
    setActing(true);
    try {
      await adminResolveDispute({
        disputeId: selectedDispute.id,
        outcome,
        note: adminNote.trim(),
        issueRefund,
        unlockAccount,
      });
      toast.success(`Dispute ${outcome === "rejected" ? "rejected" : "resolved"}`);
      setAdminNote("");
      setSelectedDispute(null);
      await loadDisputes(statusFilter);
    } catch (err) {
      toast.error(err?.message || "Action failed");
    } finally {
      setActing(false);
    }
  };

  const handleThemeStatusChange = async (themeKey, newStatus) => {
    setUpdatingTheme(themeKey);
    try {
      const res = await adminUpdateFeedbackStatus({
        themeKey,
        status: newStatus,
      });
      toast.success(
        newStatus === "shipped"
          ? `Marked shipped & notified ${res?.notifiedUsers || 0} user(s)!`
          : `Updated ${themeKey} to ${newStatus}`,
      );
      await loadFeedback();
    } catch (err) {
      toast.error(err?.message || "Failed to update feedback status");
    } finally {
      setUpdatingTheme(null);
    }
  };

  return (
    <AdminLayout
      title={`${ASSISTANT_NAME} Disputes & Feedback`}
      subtitle="Admin Triage Queue & Product Feedback"
      activeNavId="Disputes"
      onRefresh={() => {
        loadDisputes(statusFilter);
        loadFeedback();
      }}
      refreshing={loadingDisputes || loadingFeedback}
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <PadiBadge subtitle="Admin Triage Queue & Product Feedback" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              loadDisputes(statusFilter);
              loadFeedback();
            }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </Button>
        </div>

        <Tabs defaultValue="disputes" className="space-y-5">
          <TabsList className="pw-segmented grid w-full max-w-sm grid-cols-2 h-auto">
            <TabsTrigger value="disputes" className="min-h-9 rounded-pill text-xs font-semibold">
              Disputes ({visibleDisputes.length})
            </TabsTrigger>
            <TabsTrigger value="feedback" className="min-h-9 rounded-pill text-xs font-semibold">
              Feedback ({groupedFeedback.length})
            </TabsTrigger>
          </TabsList>

          {/* DISPUTES QUEUE TAB */}
          <TabsContent value="disputes" className="space-y-4 mt-0">
            <div className="flex flex-wrap gap-2">
              {["escalated", "awaiting_provider", "auto_resolved", "resolved_manual", "all"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={cn(
                    "px-3 py-1.5 rounded-pill text-xs font-semibold border transition-colors",
                    statusFilter === st
                      ? "bg-brand-tint border-brand-400 text-brand-400"
                      : "bg-card border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {st.replace(/_/g, " ")}
                </button>
              ))}
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="px-3 py-1.5 rounded-pill text-xs font-semibold border border-border bg-card text-foreground"
              >
                <option value="all">All Priorities</option>
                <option value="P0">P0 Only</option>
                <option value="P1">P1 Only</option>
                <option value="P2">P2 Only</option>
              </select>
            </div>

            {loadingDisputes ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 space-y-2.5 max-h-[70vh] overflow-y-auto pr-1">
                  {visibleDisputes.length === 0 ? (
                    <Card>
                      <CardContent className="p-6 text-center text-xs text-muted-foreground">
                        No disputes match this filter.
                      </CardContent>
                    </Card>
                  ) : (
                    visibleDisputes.map((d) => {
                      const active = selectedDispute?.id === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setSelectedDispute(d)}
                          className={cn(
                            "w-full text-left p-3.5 rounded-card border transition-all space-y-1.5",
                            active
                              ? "bg-brand-tint border-brand-400 ring-1 ring-brand-400/35"
                              : "bg-card border-border hover:border-brand-400/40",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5">
                              <ReceiptStatusPill
                                status={d.priority === "P0" ? "failed" : d.priority === "P1" ? "warning" : "info"}
                                label={d.priority || "P2"}
                              />
                              <span className="text-xs font-bold text-foreground capitalize">
                                {String(d.category || "unclassified").replace(/_/g, " ")}
                              </span>
                            </span>
                            {Number(d.amountNaira || 0) > 0 && (
                              <span className="pw-num text-xs font-extrabold text-foreground">
                                {formatNaira(d.amountNaira)}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground line-clamp-2">
                            {d.classifier?.summary || d.userNote || d.latestMessage}
                          </p>
                          <p className="pw-code text-[10px] text-muted-foreground truncate">
                            {d.txnId || d.id} · uid: {d.uid}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="lg:col-span-7">
                  {selectedDispute ? (
                    <Card>
                      <CardHeader className="border-b border-border pb-4">
                        <div className="flex items-center justify-between gap-2">
                          <CardTitle className="text-base capitalize">
                            {String(selectedDispute.category || "").replace(/_/g, " ")}
                          </CardTitle>
                          <ReceiptStatusPill
                            status={selectedDispute.priority === "P0" ? "failed" : "warning"}
                            label={`${selectedDispute.priority || "P2"} · ${selectedDispute.status}`}
                          />
                        </div>
                      </CardHeader>
                      <CardContent className="p-4 sm:p-5 space-y-4">
                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div className="pw-panel p-3">
                            <span className="pw-label block">USER UID</span>
                            <span className="pw-code text-foreground break-all">{selectedDispute.uid}</span>
                          </div>
                          <div className="pw-panel p-3">
                            <span className="pw-label block">TRANSACTION REF</span>
                            <span className="pw-code text-foreground break-all">{selectedDispute.txnId || "None"}</span>
                          </div>
                        </div>

                        {selectedDispute.classifier?.summary && (
                          <div className="pw-panel p-3 text-xs space-y-1">
                            <span className="pw-label block">{ASSISTANT_NAME.toUpperCase()} SUMMARY</span>
                            <p className="text-foreground">{selectedDispute.classifier.summary}</p>
                          </div>
                        )}

                        {selectedDispute.userNote && (
                          <div className="pw-panel p-3 text-xs space-y-1">
                            <span className="pw-label block">USER NOTE</span>
                            <p className="text-foreground">{selectedDispute.userNote}</p>
                          </div>
                        )}

                        <div className="pw-panel p-3 text-xs space-y-1">
                          <span className="pw-label block">VERIFIED EVIDENCE</span>
                          <pre className="pw-code text-[11px] text-muted-foreground overflow-x-auto max-h-48">
                            {JSON.stringify(selectedDispute.evidence || {}, null, 2)}
                          </pre>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="admin-resolve-note" className="pw-label block">
                            ADMIN RESOLUTION NOTE
                          </label>
                          <textarea
                            id="admin-resolve-note"
                            rows={2}
                            value={adminNote}
                            onChange={(e) => setAdminNote(e.target.value)}
                            placeholder="Add resolution note or rejection reason for the user..."
                            className="w-full rounded-panel border border-input bg-panel px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                          />
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={acting || !selectedDispute.txnId}
                            onClick={() => handleResolveAction({ outcome: "resolved_manual", issueRefund: true })}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Refund &amp; Resolve</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={acting}
                            onClick={() => handleResolveAction({ outcome: "resolved_manual" })}
                          >
                            <span>Mark Resolved</span>
                          </Button>
                          {selectedDispute.priority === "P0" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={acting}
                              onClick={() => handleResolveAction({ outcome: "resolved_manual", unlockAccount: true })}
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              <span>Unlock &amp; Resolve</span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={acting}
                            onClick={() => handleResolveAction({ outcome: "rejected" })}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ) : (
                    <Card>
                      <CardContent className="p-8 text-center text-xs text-muted-foreground">
                        Select a dispute to inspect evidence and take action.
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>
            )}
          </TabsContent>

          {/* FEEDBACK TAB */}
          <TabsContent value="feedback" className="space-y-4 mt-0">
            {loadingFeedback ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
              </div>
            ) : groupedFeedback.length === 0 ? (
              <Card>
                <CardContent className="p-8 text-center text-xs text-muted-foreground">
                  No product feedback collected yet.
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {groupedFeedback.map((group) => (
                  <Card key={group.themeKey}>
                    <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="pw-chip-brand text-[11px]">{group.items.length} reports</span>
                          <span className="pw-code text-xs text-muted-foreground">{group.themeKey}</span>
                        </div>
                        <CardTitle className="text-sm mt-1">{group.summary}</CardTitle>
                      </div>
                      <select
                        disabled={updatingTheme === group.themeKey}
                        value={group.status}
                        onChange={(e) => handleThemeStatusChange(group.themeKey, e.target.value)}
                        className="px-3 py-1.5 rounded-panel border border-input bg-panel text-xs font-semibold text-foreground"
                      >
                        {FEEDBACK_STATUS_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {group.items.slice(0, 10).map((it) => (
                        <div key={it.id} className="pw-panel p-2.5 text-xs flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="text-foreground">{it.note || it.classifier?.summary || "(Rating only)"}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {it.source} · {it.classifier?.area || "general"}
                              {it.rating ? ` · rating: ${it.rating}` : ""}
                            </p>
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </AdminLayout>
  );
}
