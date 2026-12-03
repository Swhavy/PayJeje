import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { ReceiptStrip } from "@/components/receipts/ReceiptParts";
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_POLICY_VERSION,
  PRIVACY_POLICY_SECTIONS,
  REFUND_POLICY_SECTIONS,
  TERMS_OF_SERVICE_SECTIONS,
  REGISTERED_COMPANY_NAME,
  REGISTERED_RC_NUMBER,
  REGISTERED_ADDRESS,
} from "@/content/legalDocs";
import { cn } from "@/lib/utils";
import { ArrowLeft, FileText, RotateCcw, ShieldCheck } from "lucide-react";

export default function LegalPage({ initialTab = "terms" }) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const sections =
    activeTab === "privacy"
      ? PRIVACY_POLICY_SECTIONS
      : activeTab === "refund"
        ? REFUND_POLICY_SECTIONS
        : TERMS_OF_SERVICE_SECTIONS;

  return (
    <div className="min-h-screen pw-app-canvas text-foreground flex flex-col">
      <Navbar />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-24 pb-12 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate(-1)}
            className="text-muted-foreground hover:text-foreground -ml-2"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </Button>
          <span className="pw-chip-brand text-[11px]">
            Policy {LEGAL_POLICY_VERSION}
          </span>
        </div>

        <div className="pw-glass-hero overflow-hidden">
          <ReceiptStrip />
          <div className="p-5 sm:p-7 space-y-5">
            <div className="space-y-1.5">
              <h1 className="pw-page-title">PayWaka Legal, Privacy &amp; Refunds</h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Effective {LEGAL_EFFECTIVE_DATE} · Operated by {REGISTERED_COMPANY_NAME}
                {REGISTERED_RC_NUMBER ? ` (${REGISTERED_RC_NUMBER})` : ""}
                {REGISTERED_ADDRESS ? ` · ${REGISTERED_ADDRESS}` : ""}
              </p>
            </div>

            <div className="pw-segmented grid grid-cols-3 max-w-xl">
              <Link
                to="/terms"
                onClick={() => setActiveTab("terms")}
                className={cn(
                  "min-h-10 text-xs font-bold rounded-pill transition-all inline-flex items-center justify-center gap-1.5 px-2",
                  activeTab === "terms"
                    ? "bg-card text-brand-400 shadow-sm border border-brand-400/30"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Terms &amp; Conditions</span>
              </Link>
              <Link
                to="/privacy"
                onClick={() => setActiveTab("privacy")}
                className={cn(
                  "min-h-10 text-xs font-bold rounded-pill transition-all inline-flex items-center justify-center gap-1.5 px-2",
                  activeTab === "privacy"
                    ? "bg-card text-brand-400 shadow-sm border border-brand-400/30"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Privacy Policy</span>
              </Link>
              <Link
                to="/refund-policy"
                onClick={() => setActiveTab("refund")}
                className={cn(
                  "min-h-10 text-xs font-bold rounded-pill transition-all inline-flex items-center justify-center gap-1.5 px-2",
                  activeTab === "refund"
                    ? "bg-card text-brand-400 shadow-sm border border-brand-400/30"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Refund Policy</span>
              </Link>
            </div>

            <div className="space-y-3.5 pt-1">
              {sections.map((section) => (
                <section
                  key={section.title}
                  className="pw-panel p-4 space-y-1.5"
                >
                  <h2 className="text-sm sm:text-base font-bold text-foreground">
                    {section.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    {section.body}
                  </p>
                </section>
              ))}
            </div>

            <div className="pt-2 border-t border-border flex flex-wrap items-center justify-between gap-3">
              <p className="text-caption text-muted-foreground">
                Ready to create your account?
              </p>
              <Link to="/auth/register">
                <Button size="sm">Continue to Sign Up</Button>
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
