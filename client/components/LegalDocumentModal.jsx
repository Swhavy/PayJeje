import { useState, useEffect } from "react";
import ModalPortal from "@/components/ui/ModalPortal";
import { Button } from "@/components/ui/button";
import { ReceiptStrip } from "@/components/receipts/ReceiptParts";
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_POLICY_VERSION,
  PRIVACY_POLICY_SECTIONS,
  REFUND_POLICY_SECTIONS,
  TERMS_OF_SERVICE_SECTIONS,
} from "@/content/legalDocs";
import { cn } from "@/lib/utils";
import { FileText, RotateCcw, ShieldCheck, X } from "lucide-react";

export default function LegalDocumentModal({
  isOpen,
  initialTab = "terms",
  onClose,
  onAccept,
}) {
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || "terms");
    }
  }, [isOpen, initialTab]);

  const sections =
    activeTab === "privacy"
      ? PRIVACY_POLICY_SECTIONS
      : activeTab === "refund"
        ? REFUND_POLICY_SECTIONS
        : TERMS_OF_SERVICE_SECTIONS;

  return (
    <ModalPortal
      isOpen={Boolean(isOpen)}
      onClose={onClose}
      variant="sheet"
      noPadding
      maxWidthClass="max-w-2xl"
      ariaLabel="PayWaka Legal Documents"
    >
      <ReceiptStrip />

      <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-border shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-card-title text-foreground">
              Legal &amp; Privacy
            </h2>
            <span className="pw-chip-brand text-[10px]">
              {LEGAL_POLICY_VERSION}
            </span>
          </div>
          <p className="text-caption text-muted-foreground">
            Effective {LEGAL_EFFECTIVE_DATE} · Review before creating your account
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close legal dialog"
          className="pw-tap pw-pressable inline-flex items-center justify-center rounded-panel hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="px-4 sm:px-6 pt-3 shrink-0">
        <div className="pw-segmented grid grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveTab("terms")}
            className={cn(
              "min-h-10 text-xs font-bold rounded-pill transition-all inline-flex items-center justify-center gap-1.5 px-2",
              activeTab === "terms"
                ? "bg-card text-brand-400 shadow-sm border border-brand-400/30"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Terms</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("privacy")}
            className={cn(
              "min-h-10 text-xs font-bold rounded-pill transition-all inline-flex items-center justify-center gap-1.5 px-2",
              activeTab === "privacy"
                ? "bg-card text-brand-400 shadow-sm border border-brand-400/30"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Privacy</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("refund")}
            className={cn(
              "min-h-10 text-xs font-bold rounded-pill transition-all inline-flex items-center justify-center gap-1.5 px-2",
              activeTab === "refund"
                ? "bg-card text-brand-400 shadow-sm border border-brand-400/30"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Refunds</span>
          </button>
        </div>
      </div>

      <div className="px-4 sm:px-6 py-4 overflow-y-auto flex-1 space-y-4 max-h-[58vh]">
        {sections.map((section) => (
          <section
            key={section.title}
            className="pw-panel p-3.5 sm:p-4 space-y-1.5"
          >
            <h3 className="text-sm font-bold text-foreground">
              {section.title}
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {section.body}
            </p>
          </section>
        ))}
      </div>

      <div className="px-4 sm:px-6 py-3.5 border-t border-border flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 shrink-0 pb-safe">
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
        {onAccept && (
          <Button
            type="button"
            onClick={() => {
              onAccept();
              onClose?.();
            }}
          >
            Read &amp; Accept Terms &amp; Privacy
          </Button>
        )}
      </div>
    </ModalPortal>
  );
}
