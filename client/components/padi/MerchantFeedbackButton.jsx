import React, { useState } from "react";
import { Loader2, MessageSquarePlus, X } from "lucide-react";
import ModalPortal from "@/components/ui/ModalPortal";
import { Button } from "@/components/ui/button";
import { ReceiptStrip } from "@/components/receipts/ReceiptParts";
import PadiBadge from "@/components/padi/PadiBadge";
import useCloudfunc from "@/components/useCloudfunc";
import { ASSISTANT_NAME } from "@/lib/padiConfig";
import { toast } from "sonner";

export default function MerchantFeedbackButton({ className = "" }) {
  const { submitFeedback } = useCloudfunc();
  const [isOpen, setIsOpen] = useState(false);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    const clean = note.trim();
    if (!clean) {
      toast.warning("Enter your suggestion first.");
      return;
    }
    setSending(true);
    try {
      await submitFeedback({
        source: "merchant",
        note: clean,
        serviceCategory: "vouchers",
        platform: "pwa",
      });
      toast.success("Merchant suggestion sent to PayWaka!");
      setNote("");
      setIsOpen(false);
    } catch (err) {
      toast.error(err?.message || "Failed to send suggestion.");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={
          className ||
          "inline-flex items-center gap-1.5 text-xs font-semibold text-brand-400 hover:underline"
        }
      >
        <MessageSquarePlus className="w-3.5 h-3.5" />
        <span>Suggest an improvement</span>
      </button>

      <ModalPortal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        noPadding
        maxWidthClass="max-w-md"
        ariaLabel="Merchant Improvement Feedback"
      >
        <ReceiptStrip />
        <div className="p-4 sm:p-5 border-b border-border flex items-start justify-between gap-3">
          <PadiBadge subtitle="Merchant Terminal Feedback" compact />
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="pw-tap pw-pressable rounded-panel hover:bg-muted text-muted-foreground"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 sm:p-5 space-y-3">
          <textarea
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={`Tell ${ASSISTANT_NAME} how we can improve merchant voucher scanning, discount offers, or campaign tools...`}
            className="w-full rounded-panel border border-input bg-panel px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
          />
          <Button
            type="button"
            className="w-full"
            disabled={sending}
            onClick={handleSend}
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              "Send Merchant Feedback"
            )}
          </Button>
        </div>
      </ModalPortal>
    </>
  );
}
