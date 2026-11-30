import React, { useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import useCloudfunc from "@/components/useCloudfunc";
import PadiReportSheet from "@/components/padi/PadiReportSheet";
import { ASSISTANT_NAME, PADI_FEEDBACK_NEGATIVE_CHIPS } from "@/lib/padiConfig";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/**
 * Non-modal inline feedback bar for post-transaction (thumbs up/down)
 * and post-dispute (1–5 satisfaction) flows.
 * Never auto-creates disputes; shows a gentle suggestion button if Padi
 * classifies the note as a money issue.
 */
export default function PadiFeedbackBar({
  mode = "post_txn", // "post_txn" | "post_dispute"
  txnId = null,
  disputeId = null,
  serviceCategory = "general",
  transactionForSheet = null,
  className = "",
}) {
  const { submitFeedback } = useCloudfunc();

  const [rating, setRating] = useState(null);
  const [selectedChips, setSelectedChips] = useState([]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [suggestDispute, setSuggestDispute] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);

  const toggleChip = (chip) => {
    setSelectedChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip],
    );
  };

  const handleSend = async (overrideRating = rating) => {
    if (submitting || overrideRating === null) return;
    setSubmitting(true);
    try {
      const res = await submitFeedback({
        source: mode,
        rating: overrideRating,
        chips: selectedChips,
        note: note.trim(),
        txnId,
        disputeId,
        serviceCategory,
        platform: "pwa",
      });
      setSubmitted(true);
      setSuggestDispute(Boolean(res?.suggestDispute));
    } catch (err) {
      toast.error(err?.message || "Could not submit feedback right now.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <>
        <div
          className={cn(
            "pw-panel p-3 text-xs space-y-2 border-brand-400/25",
            className,
          )}
        >
          <div className="flex items-center gap-2 text-brand-400 font-semibold">
            <Check className="w-4 h-4 shrink-0" />
            <span>Thanks for helping {ASSISTANT_NAME} improve PayWaka.</span>
          </div>
          {suggestDispute && (
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/70">
              <span className="text-muted-foreground flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-warning shrink-0" />
                Looks like a problem with a transaction. Report it?
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-[11px] shrink-0"
                onClick={() => setIsReportOpen(true)}
              >
                Report it
              </Button>
            </div>
          )}
        </div>

        <PadiReportSheet
          isOpen={isReportOpen}
          onClose={() => setIsReportOpen(false)}
          transaction={
            transactionForSheet || {
              id: txnId,
              tx_ref: txnId,
              category: serviceCategory,
            }
          }
        />
      </>
    );
  }

  return (
    <div className={cn("pw-panel p-3 space-y-2.5", className)}>
      {mode === "post_txn" ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            How was this experience?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Thumbs up"
              disabled={submitting}
              onClick={() => {
                setRating("up");
                handleSend("up");
              }}
              className={cn(
                "pw-pressable p-1.5 rounded-panel border transition-colors",
                rating === "up"
                  ? "bg-brand-tint border-brand-400 text-brand-400"
                  : "border-border text-muted-foreground hover:text-brand-400",
              )}
            >
              <ThumbsUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Thumbs down"
              disabled={submitting}
              onClick={() => setRating("down")}
              className={cn(
                "pw-pressable p-1.5 rounded-panel border transition-colors",
                rating === "down"
                  ? "bg-destructive/10 border-destructive/40 text-destructive"
                  : "border-border text-muted-foreground hover:text-destructive",
              )}
            >
              <ThumbsDown className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <span className="text-xs font-medium text-muted-foreground block">
            Were you satisfied with how {ASSISTANT_NAME} handled this?
          </span>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setRating(num)}
                className={cn(
                  "pw-pressable pw-num flex-1 h-8 rounded-panel border text-xs font-bold transition-colors",
                  rating === num
                    ? "bg-brand-tint border-brand-400 text-brand-400"
                    : "border-border bg-card text-foreground hover:border-brand-400/40",
                )}
              >
                {num}
              </button>
            ))}
          </div>
        </div>
      )}

      {(rating === "down" || (mode === "post_dispute" && rating !== null)) && (
        <div className="space-y-2 pt-1">
          {rating === "down" && (
            <div className="flex flex-wrap gap-1.5">
              {PADI_FEEDBACK_NEGATIVE_CHIPS.map((chip) => {
                const active = selectedChips.includes(chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => toggleChip(chip)}
                    className={cn(
                      "px-2.5 py-1 rounded-pill text-[11px] font-semibold border transition-colors",
                      active
                        ? "bg-brand-tint border-brand-400 text-brand-400"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          )}

          <textarea
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note for our product team..."
            className="w-full rounded-panel border border-input bg-card px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
          />
          <Button
            type="button"
            size="sm"
            className="w-full h-8 text-xs"
            disabled={submitting}
            onClick={() => handleSend(rating)}
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              "Send feedback"
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
