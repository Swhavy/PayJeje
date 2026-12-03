import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  Loader2,
  MessageSquarePlus,
  Send,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ReceiptStatusPill } from "@/components/receipts/ReceiptParts";
import PadiBadge from "@/components/padi/PadiBadge";
import PadiReportSheet from "@/components/padi/PadiReportSheet";
import useCloudfunc from "@/components/useCloudfunc";
import { useWalletFeatureFlag } from "@/components/hooks/useWalletFeatureFlag";
import {
  ASSISTANT_NAME,
  PADI_FAQ_ITEMS,
  getPadiFaqItems,
} from "@/lib/padiConfig";
import { formatNaira } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/**
 * Secondary Free-Text Padi Support & Product Improvement Surface (Settings > Help).
 * If Padi cannot match a transaction reference, shows the user's last 10 transactions
 * to pick from before running provider verification.
 */
export default function PadiHelpDrawer() {
  const navigate = useNavigate();
  const { padiChat, submitFeedback } = useCloudfunc();
  const { walletEnabled } = useWalletFeatureFlag();
  const faqItems = getPadiFaqItems(walletEnabled);

  const [issueText, setIssueText] = useState("");
  const [submittingIssue, setSubmittingIssue] = useState(false);
  const [recentTxns, setRecentTxns] = useState([]);
  const [needsTxnPick, setNeedsTxnPick] = useState(false);
  const [paymentRefInput, setPaymentRefInput] = useState("");
  const [pendingNote, setPendingNote] = useState("");
  const [disputeOutcome, setDisputeOutcome] = useState(null);
  const [openFaqId, setOpenFaqId] = useState(PADI_FAQ_ITEMS[0]?.id || null);

  const [feedbackText, setFeedbackText] = useState("");
  const [submittingFb, setSubmittingFb] = useState(false);
  const [fbSent, setFbSent] = useState(false);
  const [suggestDispute, setSuggestDispute] = useState(false);
  const [isReportSheetOpen, setIsReportSheetOpen] = useState(false);

  const handleAskPadi = async ({
    pickedTxnId = null,
    paymentRef = null,
    category = null,
    confirmSecurityLock = false,
    overrideNote = null,
  } = {}) => {
    const clean = (overrideNote ?? issueText).trim() || pendingNote;
    if (!clean && !pickedTxnId && !paymentRef && !confirmSecurityLock) {
      toast.warning(
        `Describe your issue or question first so ${ASSISTANT_NAME} can check it.`,
      );
      return;
    }
    setSubmittingIssue(true);
    try {
      const res = await padiChat({
        message: clean,
        txnId: pickedTxnId || null,
        paymentRef: paymentRef || null,
        category: category || null,
        confirmSecurityLock: Boolean(confirmSecurityLock),
      });
      if (res?.needsTxnSelection) {
        setPendingNote(clean);
        setRecentTxns(res.recentTransactions || []);
        setNeedsTxnPick(true);
        setDisputeOutcome(null);
      } else {
        setNeedsTxnPick(false);
        setPaymentRefInput("");
        setPendingNote(res?.pendingNote || clean);
        setDisputeOutcome(res);
        if (!pickedTxnId && !paymentRef && !confirmSecurityLock) {
          setIssueText("");
        }
      }
    } catch (err) {
      toast.error(
        err?.message || `${ASSISTANT_NAME} could not process your request.`,
      );
    } finally {
      setSubmittingIssue(false);
    }
  };

  const handleSubmitImprovement = async () => {
    const clean = feedbackText.trim();
    if (!clean) {
      toast.warning("Please enter a suggestion or improvement idea.");
      return;
    }
    setSubmittingFb(true);
    try {
      const res = await submitFeedback({
        source: "settings",
        note: clean,
        platform: "pwa",
      });
      setFbSent(true);
      setSuggestDispute(Boolean(res?.suggestDispute));
      setFeedbackText("");
      toast.success("Suggestion sent to the PayWaka team!");
    } catch (err) {
      toast.error(err?.message || "Unable to submit feedback right now.");
    } finally {
      setSubmittingFb(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Ask Padi (Dispute Triage) */}
      <Card>
        <CardHeader className="border-b border-border pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 space-y-0">
          <div className="min-w-0 flex-1">
            <PadiBadge
              subtitle={`Describe your issue — ${ASSISTANT_NAME} checks provider records in seconds`}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full sm:w-auto shrink-0"
            onClick={() => navigate("/support/disputes")}
          >
            <span>My Tickets</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="padi-help-input" className="pw-label block">
              DESCRIBE YOUR ISSUE
            </label>
            <textarea
              id="padi-help-input"
              rows={3}
              maxLength={1000}
              value={issueText}
              onChange={(e) => setIssueText(e.target.value)}
              placeholder="e.g. My ₦2,000 MTN data payment succeeded in my wallet but data has not arrived, or I noticed unknown activity..."
              className="w-full rounded-panel border border-input bg-panel px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
            />
          </div>

          <Button
            type="button"
            className="w-full sm:w-auto"
            disabled={submittingIssue}
            onClick={() => handleAskPadi()}
          >
            {submittingIssue ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Checking with {ASSISTANT_NAME}...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Ask {ASSISTANT_NAME}</span>
              </>
            )}
          </Button>

          {needsTxnPick && recentTxns.length > 0 && (
            <div className="pw-panel p-4 space-y-3 border-brand-400/30">
              <p className="text-xs font-bold text-foreground">
                Select the transaction this issue is about:
              </p>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {recentTxns.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    disabled={submittingIssue}
                    onClick={() => handleAskPadi({ pickedTxnId: tx.id })}
                    className="w-full pw-pressable flex items-center justify-between gap-3 p-2.5 rounded-panel border border-border bg-card hover:border-brand-400/50 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">
                        {tx.title}
                      </p>
                      <p className="pw-code text-[10px] text-muted-foreground truncate">
                        {tx.tx_ref}
                      </p>
                    </div>
                    <span className="pw-num text-xs font-extrabold text-foreground shrink-0">
                      {formatNaira(tx.amount)}
                    </span>
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const ref = paymentRefInput.trim();
                  if (!ref) return;
                  handleAskPadi({
                    paymentRef: ref,
                    category: "deposit_not_credited",
                  });
                }}
                className="flex items-center gap-2 pt-2 border-t border-border/70"
              >
                <input
                  type="text"
                  maxLength={120}
                  value={paymentRefInput}
                  onChange={(e) => setPaymentRefInput(e.target.value)}
                  placeholder="Missing deposit? Paste tx_ref here..."
                  className="flex-1 min-w-0 h-9 rounded-panel border border-input bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={submittingIssue || !paymentRefInput.trim()}
                >
                  Verify Ref
                </Button>
              </form>
            </div>
          )}

          {disputeOutcome && (
            <div className="pw-glass-hero p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <ReceiptStatusPill
                  status={
                    disputeOutcome.status === "auto_resolved"
                      ? "success"
                      : disputeOutcome.status === "rejected_unverified"
                        ? "failed"
                        : disputeOutcome.mode === "chat" || disputeOutcome.mode === "feedback"
                          ? "info"
                          : "warning"
                  }
                  label={
                    disputeOutcome.status === "auto_resolved"
                      ? "RESOLVED"
                      : disputeOutcome.status === "rejected_unverified"
                        ? "UNVERIFIED"
                        : disputeOutcome.mode === "chat"
                          ? "ANSWERED"
                          : disputeOutcome.mode === "feedback"
                            ? "FEEDBACK LOGGED"
                            : "UPDATED"
                  }
                />
                {disputeOutcome.disputeId && (
                  <span className="pw-code text-[11px] text-muted-foreground">
                    {disputeOutcome.disputeId}
                  </span>
                )}
              </div>
              <p className="text-sm text-foreground">
                {disputeOutcome.message}
              </p>

              {disputeOutcome.needsReference && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const ref = paymentRefInput.trim();
                    if (!ref) return;
                    handleAskPadi({
                      paymentRef: ref,
                      category: "deposit_not_credited",
                    });
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    maxLength={120}
                    value={paymentRefInput}
                    onChange={(e) => setPaymentRefInput(e.target.value)}
                    placeholder="Paste deposit tx_ref..."
                    className="flex-1 min-w-0 h-9 rounded-panel border border-input bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={submittingIssue || !paymentRefInput.trim()}
                  >
                    Verify Ref
                  </Button>
                </form>
              )}

              {(Array.isArray(disputeOutcome.clarificationChips) ||
                Array.isArray(disputeOutcome.quickChips)) && (
                <div className="flex flex-wrap gap-1.5">
                  {(
                    disputeOutcome.clarificationChips ||
                    disputeOutcome.quickChips ||
                    []
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={submittingIssue}
                      onClick={() =>
                        handleAskPadi({
                          overrideNote: chip.label,
                          category: chip.id,
                        })
                      }
                      className="pw-pressable px-3 py-1.5 rounded-pill text-xs font-medium bg-card border border-border text-foreground hover:border-brand-400/50 transition-colors"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}

              {disputeOutcome.requiresSecurityConfirmation && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={submittingIssue}
                  onClick={() =>
                    handleAskPadi({
                      confirmSecurityLock: true,
                      overrideNote:
                        disputeOutcome.pendingNote ||
                        "Unauthorized account activity",
                    })
                  }
                >
                  Yes, lock my withdrawals &amp; alert security
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* PayWaka FAQs */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <HelpCircle className="w-4.5 h-4.5 text-brand-400" />
            <span>PayWaka FAQs</span>
          </CardTitle>
          <CardDescription>
            Quick answers on PayWaka features, streaks, referrals, fees, and support.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 space-y-2">
          {faqItems.map((faq) => {
            const expanded = openFaqId === faq.id;
            return (
              <div
                key={faq.id}
                className="rounded-panel border border-border bg-panel overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenFaqId(expanded ? null : faq.id)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold text-foreground hover:bg-muted/40 transition-colors"
                >
                  <span>{faq.question}</span>
                  <ChevronDown
                    className={cn(
                      "w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-150",
                      expanded && "rotate-180 text-brand-400",
                    )}
                  />
                </button>
                {expanded && (
                  <div className="px-3 pb-3 pt-1 text-xs text-muted-foreground leading-relaxed border-t border-border/60">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Suggest an Improvement */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquarePlus className="w-4.5 h-4.5 text-brand-400" />
            <span>Suggest an Improvement</span>
          </CardTitle>
          <CardDescription>
            Share product ideas, missing bundles, or UX suggestions directly
            with PayWaka.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 space-y-3">
          <textarea
            rows={3}
            maxLength={1000}
            value={feedbackText}
            onChange={(e) => {
              setFeedbackText(e.target.value);
              setFbSent(false);
            }}
            placeholder="What feature or improvement would make PayWaka better for you?"
            className="w-full rounded-panel border border-input bg-panel px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
          />
          <Button
            type="button"
            variant="outline"
            disabled={submittingFb}
            onClick={handleSubmitImprovement}
          >
            {submittingFb ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              "Submit Suggestion"
            )}
          </Button>

          {fbSent && (
            <div className="pw-panel p-3 text-xs space-y-2 border-brand-400/25">
              <div className="flex items-center gap-1.5 text-brand-400 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Feedback received — thank you!</span>
              </div>
              {suggestDispute && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border">
                  <span className="text-muted-foreground flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-warning shrink-0" />
                    Looks like a problem with a transaction. Report it?
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px] shrink-0"
                    onClick={() => setIsReportSheetOpen(true)}
                  >
                    Report it
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <PadiReportSheet
        isOpen={isReportSheetOpen}
        onClose={() => setIsReportSheetOpen(false)}
      />
    </div>
  );
}
