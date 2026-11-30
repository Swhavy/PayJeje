import React, { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { db, auth } from "@/firebaseConfig";
import DashboardLayout from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ReceiptStatusPill } from "@/components/receipts/ReceiptParts";
import PadiBadge from "@/components/padi/PadiBadge";
import PadiFeedbackBar from "@/components/padi/PadiFeedbackBar";
import PadiReportSheet from "@/components/padi/PadiReportSheet";
import PaywakaLoader from "@/components/ui/PaywakaLoader";
import { ASSISTANT_NAME } from "@/lib/padiConfig";
import { formatNaira } from "@/lib/format";
import { ChevronDown, ChevronUp, Plus, ShieldAlert } from "lucide-react";

function statusPillProps(status) {
  switch (status) {
    case "auto_resolved":
      return {
        status: "success",
        label: `RESOLVED BY ${ASSISTANT_NAME.toUpperCase()}`,
      };
    case "resolved_manual":
      return { status: "success", label: "RESOLVED" };
    case "awaiting_provider":
      return { status: "pending", label: "VERIFYING" };
    case "escalated":
      return { status: "warning", label: "HUMAN REVIEW" };
    case "rejected":
    case "rejected_unverified":
      return {
        status: "failed",
        label: status === "rejected_unverified" ? "UNVERIFIED" : "CLOSED",
      };
    case "needs_clarification":
    case "needs_reference":
      return { status: "info", label: "NEEDS DETAILS" };
    default:
      return { status: "info", label: "OPEN" };
  }
}

function DisputeTimeline({ disputeId }) {
  const [events, setEvents] = useState([]);
  useEffect(() => {
    if (!disputeId) return;
    const q = query(
      collection(db, "disputes", disputeId, "events"),
      orderBy("createdAt", "asc"),
    );
    return onSnapshot(q, (snap) => {
      setEvents(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
  }, [disputeId]);

  if (events.length === 0) return null;
  return (
    <div className="pt-3 border-t border-border/70 space-y-2">
      <span className="pw-label block">TIMELINE</span>
      <ul className="space-y-1.5">
        {events.map((ev) => (
          <li
            key={ev.id}
            className="text-xs text-muted-foreground flex items-start gap-2"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-brand-400 mt-1.5 shrink-0" />
            <span>
              <strong className="text-foreground capitalize">
                {String(ev.type || "event").replace(/_/g, " ")}
              </strong>
              {ev.message || ev.note ? `: ${ev.message || ev.note}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function PadiDisputes() {
  const reduxUser = useSelector((state) => state.user?.user || {});
  const uid = reduxUser?.uid || auth.currentUser?.uid;

  const [disputes, setDisputes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageSize, setPageSize] = useState(20);
  const [expandedId, setExpandedId] = useState(null);
  const [isNewOpen, setIsNewOpen] = useState(false);

  useEffect(() => {
    if (!uid) {
      setLoading(false);
      return;
    }
    const q = query(
      collection(db, "disputes"),
      where("uid", "==", uid),
      orderBy("createdAt", "desc"),
      limit(pageSize),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDisputes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      () => setLoading(false),
    );
    return () => unsub();
  }, [uid, pageSize]);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <PadiBadge subtitle="Track your transaction checks and support resolutions" />
          </div>
          <Button type="button" onClick={() => setIsNewOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Report an Issue</span>
          </Button>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <PaywakaLoader
              variant="inline"
              label={`Loading your ${ASSISTANT_NAME} tickets...`}
            />
          </div>
        ) : disputes.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-foreground">
                No disputes yet
              </p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                If a payment or voucher ever goes wrong, tap &ldquo;Report
                issue&rdquo; on any receipt and {ASSISTANT_NAME} will verify it
                with the provider in seconds.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {disputes.map((d) => {
              const pill = statusPillProps(d.status);
              const isExpanded = expandedId === d.id;
              const isResolved =
                d.status === "auto_resolved" || d.status === "resolved_manual";
              return (
                <Card key={d.id}>
                  <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <ReceiptStatusPill
                          status={pill.status}
                          label={pill.label}
                        />
                        {d.priority === "P0" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-destructive">
                            <ShieldAlert className="w-3 h-3" />
                            SECURITY
                          </span>
                        )}
                        <span className="pw-code text-[11px] text-muted-foreground">
                          {d.txnId || d.id}
                        </span>
                      </div>
                      <CardTitle className="text-base capitalize">
                        {String(d.category || "unclassified").replace(
                          /_/g,
                          " ",
                        )}
                      </CardTitle>
                    </div>
                    {Number(d.amountNaira || 0) > 0 && (
                      <span className="pw-num text-sm font-extrabold text-foreground shrink-0">
                        {formatNaira(d.amountNaira)}
                      </span>
                    )}
                  </CardHeader>

                  <CardContent className="space-y-3">
                    <div className="pw-panel p-3.5 text-sm text-foreground leading-relaxed">
                      {d.latestMessage}
                    </div>

                    {isResolved && (
                      <PadiFeedbackBar
                        mode="post_dispute"
                        disputeId={d.id}
                        txnId={d.txnId || null}
                        serviceCategory={d.serviceName || "general"}
                      />
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : d.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline"
                    >
                      <span>
                        {isExpanded ? "Hide timeline" : "View timeline"}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isExpanded && <DisputeTimeline disputeId={d.id} />}
                  </CardContent>
                </Card>
              );
            })}

            {disputes.length >= pageSize && (
              <div className="flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPageSize((p) => p + 20)}
                >
                  Load more
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      <PadiReportSheet isOpen={isNewOpen} onClose={() => setIsNewOpen(false)} />
    </DashboardLayout>
  );
}
