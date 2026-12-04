import React from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { FEE_SCHEDULE } from "@/components/data";
import { PUBLIC_KYC_TIERS } from "@shared/kycTiers";
import { formatCompanyLegalLine } from "@/content/companyInfo";
import { ArrowLeft, Printer } from "lucide-react";

function formatLimitCell(naira, emptyLabel = "No hard cap") {
  if (naira === null || typeof naira === "undefined") return emptyLabel;
  if (Number(naira) === 0) return "Blocked";
  return `₦${Number(naira).toLocaleString("en-NG")}`;
}

export default function FeesPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background text-foreground print:bg-white print:text-black flex flex-col">
      <div className="print:hidden">
        <Navbar />
      </div>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 pt-24 pb-16 print:pt-6 print:pb-6 space-y-8">
        <div className="flex items-center justify-between gap-3 print:hidden">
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="gap-1.5"
          >
            <Printer className="h-4 w-4" />
            <span>Print</span>
          </Button>
        </div>

        <header className="space-y-2 border-b border-border pb-6">
          <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
            PayWaka fee schedule
          </h1>
          <p className="text-sm text-muted-foreground print:text-slate-600">
            Operated by {formatCompanyLegalLine()}.
          </p>
        </header>

        <section className="space-y-4">
          <h2 className="font-display font-bold text-lg sm:text-xl">
            Transaction fees
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print:grid-cols-3">
            {FEE_SCHEDULE.map((item) => (
              <div
                key={item.name}
                className="rounded-2xl border border-border bg-card p-5 print:border-slate-300 print:bg-white space-y-3"
              >
                <h3 className="font-bold text-base">{item.name}</h3>
                <div className="flex items-baseline gap-2">
                  <span className="font-display font-extrabold text-2xl tabular-nums">
                    {item.priceLabel}
                  </span>
                  <span className="text-xs text-muted-foreground print:text-slate-600">
                    {item.unit}
                  </span>
                </div>
                <ul className="space-y-1.5 text-xs sm:text-sm text-muted-foreground print:text-slate-700 list-disc pl-4">
                  {item.features.map((feat) => (
                    <li key={feat}>{feat}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <div>
            <h2 className="font-display font-bold text-lg sm:text-xl">
              KYC account tiers and limits
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground print:text-slate-600 mt-1">
              Transaction and wallet balance limits by verification tier.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-border bg-card print:border-slate-300 print:bg-white">
            <table className="w-full text-left border-collapse min-w-[560px]">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground print:text-slate-600">
                  <th className="py-3 px-4 font-bold">Tier</th>
                  <th className="py-3 px-4 font-bold">Requirements</th>
                  <th className="py-3 px-4 font-bold">Single limit</th>
                  <th className="py-3 px-4 font-bold">Daily limit</th>
                  <th className="py-3 px-4 font-bold">Max balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs sm:text-sm">
                {PUBLIC_KYC_TIERS.map((tier) => (
                  <tr key={tier.tier}>
                    <td className="py-3 px-4 font-semibold whitespace-nowrap">
                      {tier.label}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground print:text-slate-700">
                      {tier.requirementsSummary}
                    </td>
                    <td className="py-3 px-4 font-semibold tabular-nums whitespace-nowrap">
                      {formatLimitCell(tier.singleLimitNaira, "Blocked")}
                    </td>
                    <td className="py-3 px-4 font-semibold tabular-nums whitespace-nowrap">
                      {formatLimitCell(tier.dailyLimitNaira, "Blocked")}
                    </td>
                    <td className="py-3 px-4 font-semibold tabular-nums whitespace-nowrap">
                      {formatLimitCell(tier.maxBalanceNaira)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground print:text-slate-600">
          <span>{formatCompanyLegalLine()}</span>
          <div className="flex items-center gap-4 print:hidden">
            <Link to="/terms" className="hover:underline">
              Terms &amp; Conditions
            </Link>
            <Link to="/privacy" className="hover:underline">
              Privacy Policy
            </Link>
            <Link to="/refund-policy" className="hover:underline">
              Refund Policy
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}
