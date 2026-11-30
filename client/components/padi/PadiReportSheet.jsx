import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  X,
} from "lucide-react";
import ModalPortal from "@/components/ui/ModalPortal";
import { Button } from "@/components/ui/button";
import {
  ReceiptStatusPill,
  ReceiptStrip,
} from "@/components/receipts/ReceiptParts";
import PadiBadge from "@/components/padi/PadiBadge";
import useCloudfunc from "@/components/useCloudfunc";
import { ASSISTANT_NAME, getPadiChipsForTransaction } from "@/lib/padiConfig";
import { formatNaira } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

function mapDisputeStatusPill(status) {
  if (status === "auto_resolved" || status === "resolved_manual") {
    return {
      pill: "success",
      label:
        status === "auto_resolved"
          ? `RESOLVED BY ${ASSISTANT_NAME.toUpperCase()}`
          : "RESOLVED",
    };
  }
  if (status === "awaiting_provider") {
    return { pill: "pending", label: "VERIFYING WITH PROVIDER" };
  }
  if (status === "escalated") {
    return { pill: "warning", label: "ESCALATED TO SUPPORT" };
  }
  if (status === "rejected" || status === "rejected_unverified") {
    return {
      pill: "failed",
      label: status === "rejected_unverified" ? "UNVERIFIED" : "CLOSED",
    };
  }
  if (status === "needs_clarification" || status === "needs_reference") {
    return { pill: "info", label: "NEEDS DETAILS" };
  }
  return { pill: "info", label: "OPEN" };
}

export default function PadiReportSheet({
  isOpen,
  onClose,
  transaction = null,
  initialCategory = null,
}) {
  const navigate = useNavigate();
  const { openDispute } = useCloudfunc();

  const chips = useMemo(
    () => getPadiChipsForTransaction(transaction || {}),
    [transaction],
  );

  const [selectedCategory, setSelectedCategory] = useState(
    initialCategory || chips[0]?.id || "other",
  );
  const [userNote, setUserNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedCategory(initialCategory || chips[0]?.id || "other");
      setUserNote("");
      setResult(null);
      setSubmitting(false);
    }
  }, [isOpen, initialCategory, chips]);

  const txnId = String(
    transaction?.tx_ref || transaction?.reference || transaction?.id || "",
  ).trim();
  const amount = Number(transaction?.amount || transaction?.discountNaira || 0);
  const title =
    transaction?.title ||
    transaction?.offerTitle ||
    transaction?.category ||
    "PayWaka Transaction";

  const handleSubmit = async (requestManualReview = false) => {
    if (!selectedCategory || submitting) return;
    setSubmitting(true);
    try {
      const res = await openDispute({
        source: "button",
        txnId: txnId || null,
        category: selectedCategory,
        userNote: userNote.trim(),
        requestManualReview: Boolean(requestManualReview),
      });
      setResult(res);
      if (res?.status === "auto_resolved") {
        toast.success(`${ASSISTANT_NAME} resolved your issue`);
      } else if (res?.status === "escalated") {
        toast.info(`${ASSISTANT_NAME} escalated your case to PayWaka Support`);
      }
    } catch (err) {
      toast.error(
        err?.message ||
          `${ASSISTANT_NAME} could not submit this issue right now.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const pillInfo = result ? mapDisputeStatusPill(result.status) : null;

  return (
    <ModalPortal
      isOpen={Boolean(isOpen)}
      onClose={onClose}
      variant="sheet"
      noPadding
      maxWidthClass="max-w-md"
      ariaLabel={`Report issue with ${ASSISTANT_NAME}`}
    >
      <ReceiptStrip />

      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-border flex items-start justify-between gap-3">
        <PadiBadge subtitle="Instant verification & resolution" />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${ASSISTANT_NAME} support sheet`}
            className="pw-tap pw-pressable inline-flex items-center justify-center rounded-panel hover:bg-muted text-muted-foreground hover:text-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Transaction Context */}
        {txnId && (
          <div className="pw-panel p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="pw-label block">TRANSACTION</span>
              <p className="text-sm font-bold text-foreground truncate">
                {title}
              </p>
              <p className="pw-code text-[11px] text-muted-foreground truncate mt-0.5">
                {txnId}
              </p>
            </div>
            {amount > 0 && (
              <div className="text-right shrink-0">
                <span className="pw-label block">AMOUNT</span>
                <p className="pw-num text-sm font-extrabold text-foreground">
                  {formatNaira(amount)}
                </p>
              </div>
            )}
          </div>
        )}

        {!result ? (
          <>
            <div className="space-y-2">
              <span className="pw-label block">WHAT WENT WRONG?</span>
              <div className="flex flex-wrap gap-2">
                {chips.map((chip) => {
                  const active = selectedCategory === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setSelectedCategory(chip.id)}
                      className={cn(
                        "pw-pressable px-3 py-2 rounded-pill text-xs font-semibold border transition-all text-left",
                        active
                          ? "bg-brand-tint border-brand-400 text-brand-400 ring-1 ring-brand-400/35"
                          : "bg-panel border-border text-foreground hover:border-brand-400/40",
                      )}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="padi-note" className="pw-label block">
                ADDITIONAL NOTE (OPTIONAL)
              </label>
              <textarea
                id="padi-note"
                rows={3}
                maxLength={1000}
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                placeholder="Share any quick detail (e.g. number entered or what you noticed)..."
                className="w-full rounded-panel border border-input bg-panel px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
              />
              <p className="text-[11px] text-muted-foreground text-right">
                {userNote.length}/1000
              </p>
            </div>

            <Button
              type="button"
              className="w-full h-11"
              disabled={submitting}
              onClick={() => handleSubmit(false)}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{ASSISTANT_NAME} is verifying with provider...</span>
                </>
              ) : (
                <span>Verify &amp; Resolve with {ASSISTANT_NAME}</span>
              )}
            </Button>
          </>
        ) : (
          <div className="space-y-4">
            <div className="pw-glass-hero p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <ReceiptStatusPill
                  status={pillInfo.pill}
                  label={pillInfo.label}
                />
                {result.duplicate && (
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Existing ticket
                  </span>
                )}
              </div>
              <p className="text-sm leading-relaxed text-foreground">
                {result.message}
              </p>
              {result.priority === "P0" && (
                <div className="flex items-start gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/25 rounded-panel p-2.5">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Outgoing transfers and purchases are temporarily locked for
                    your safety.
                  </span>
                </div>
              )}
            </div>

            {result.suggestManualReview && (
              <Button
                type="button"
                variant="outline"
                className="w-full h-10"
                disabled={submitting}
                onClick={() => handleSubmit(true)}
              >
                Request Manual Review Anyway
              </Button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onClose?.();
                  navigate("/support/disputes");
                }}
              >
                <span>View Tickets</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button type="button" onClick={onClose}>
                <CheckCircle2 className="w-4 h-4" />
                <span>Done</span>
              </Button>
            </div>
          </div>
        )}
      </div>
    </ModalPortal>
  );
}
