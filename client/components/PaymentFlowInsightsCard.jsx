import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { computePaymentFlowInsights } from "@/lib/paymentFlowInsights";
import { formatPlanPrice, formatSignedNaira } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE_DOT = {
  gold: "bg-warning",
  brand: "bg-brand-400",
  neutral: "bg-muted-foreground",
};

export default function PaymentFlowInsightsCard({
  transactions = [],
  totalPoints = 0,
  pointsChange = 0,
  pointsIncrease = true,
  refChange = 0,
  refIncrease = true,
  inflowChange = null,
  inflowIncrease = null,
  hide = false,
}) {
  const [expanded, setExpanded] = useState(true);

  const insights = useMemo(
    () =>
      computePaymentFlowInsights(transactions, {
        totalPoints,
        pointsChange,
        pointsIncrease,
        refChange,
        refIncrease,
        inflowChange,
        inflowIncrease,
      }),
    [
      transactions,
      totalPoints,
      pointsChange,
      pointsIncrease,
      refChange,
      refIncrease,
      inflowChange,
      inflowIncrease,
    ],
  );

  const peakMonthlyValue = useMemo(() => {
    const vals = insights.months.flatMap((m) => [m.inflow, m.outflow]);
    return Math.max(1, ...vals);
  }, [insights.months]);

  return (
    <Card className="overflow-hidden border-brand-400/20">
      <div className="p-4 sm:p-5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="w-full flex items-center justify-between gap-3 text-left min-h-11 rounded-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="pw-tile h-9 w-9 shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="pw-label text-brand-400">
                  3-MONTH PERFORMANCE INSIGHTS
                </span>
                <span className="pw-chip text-[10px] py-0.5 px-2">
                  {insights.periodLabel}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {insights.hasActivity
                  ? `${insights.transactionCount} completed transaction${insights.transactionCount === 1 ? "" : "s"} analyzed`
                  : "Track your 3-month inflow, spend, and reward trends"}
              </p>
            </div>
          </div>

          <span className="h-8 w-8 rounded-panel border border-border bg-panel inline-flex items-center justify-center text-muted-foreground shrink-0">
            <ChevronDown
              className={cn(
                "h-4 w-4 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                expanded && "rotate-180",
              )}
            />
          </span>
        </button>

        <div
          aria-hidden={!expanded}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
            expanded
              ? "grid-rows-[1fr] opacity-100"
              : "grid-rows-[0fr] opacity-0 pointer-events-none",
          )}
        >
          <div className="overflow-hidden min-h-0">
            <CardContent
              className={cn(
                "px-0 pb-0 pt-4 space-y-4 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                expanded ? "translate-y-0" : "-translate-y-2",
              )}
            >
              {/* 3-Month Cash Flow Summary KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <div className="pw-panel p-3 flex items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <span className="pw-label block">3M INFLOW</span>
                    <p className="pw-num text-base sm:text-lg font-extrabold text-brand-400">
                      {hide ? "₦••••••" : formatPlanPrice(insights.totalInflow)}
                    </p>
                  </div>
                  <div className="pw-tile h-8 w-8 shrink-0">
                    <ArrowDownLeft className="h-4 w-4" />
                  </div>
                </div>

                <div className="pw-panel p-3 flex items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <span className="pw-label block">3M OUTFLOW</span>
                    <p className="pw-num text-base sm:text-lg font-extrabold text-foreground">
                      {hide ? "₦••••••" : formatPlanPrice(insights.totalOutflow)}
                    </p>
                  </div>
                  <div className="pw-tile-ruby h-8 w-8 shrink-0">
                    <ArrowUpRight className="h-4 w-4" />
                  </div>
                </div>

                <div className="pw-panel p-3 flex items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <span className="pw-label block">3M NET FLOW</span>
                    <p
                      className={cn(
                        "pw-num text-base sm:text-lg font-extrabold",
                        insights.netFlow > 0
                          ? "text-brand-400"
                          : insights.netFlow < 0
                            ? "text-destructive"
                            : "text-foreground",
                      )}
                    >
                      {hide
                        ? "₦••••••"
                        : insights.netFlow === 0
                          ? formatPlanPrice(0)
                          : formatSignedNaira(
                            Math.abs(insights.netFlow),
                            insights.netFlow >= 0,
                          )}
                    </p>
                  </div>
                  <div
                    className={cn(
                      "h-8 w-8 shrink-0",
                      insights.netFlow >= 0 ? "pw-tile-neutral" : "pw-tile-ruby",
                    )}
                  >
                    <TrendingUp className="h-4 w-4" />
                  </div>
                </div>
              </div>

              {insights.hasActivity ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
                  {/* 3-Month Bar Rhythm */}
                  <div className="pw-panel p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="pw-label">MONTHLY FLOW COMPARISON</span>
                      <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-pill bg-brand-400" />
                          In
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-pill bg-destructive" />
                          Out
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      {insights.months.map((m) => {
                        const inflowHeight = Math.max(
                          m.inflow > 0 ? 12 : 4,
                          Math.round((m.inflow / peakMonthlyValue) * 100),
                        );
                        const outflowHeight = Math.max(
                          m.outflow > 0 ? 12 : 4,
                          Math.round((m.outflow / peakMonthlyValue) * 100),
                        );
                        return (
                          <div
                            key={m.key}
                            className="rounded-panel border border-border/60 bg-background/40 p-2.5 flex flex-col items-center gap-2"
                          >
                            <div className="h-16 w-full flex items-end justify-center gap-2">
                              <div
                                title={`${m.label} Inflow: ${formatPlanPrice(m.inflow)}`}
                                className={cn(
                                  "w-3 rounded-t-sm transition-all",
                                  m.inflow > 0 ? "bg-brand-500" : "bg-border/50",
                                )}
                                style={{ height: `${inflowHeight}%` }}
                              />
                              <div
                                title={`${m.label} Outflow: ${formatPlanPrice(m.outflow)}`}
                                className={cn(
                                  "w-3 rounded-t-sm transition-all",
                                  m.outflow > 0
                                    ? "bg-destructive/80"
                                    : "bg-border/50",
                                )}
                                style={{ height: `${outflowHeight}%` }}
                              />
                            </div>
                            <div className="text-center w-full space-y-0.5">
                              <span className="text-[11px] font-bold text-foreground block">
                                {m.label}
                              </span>
                              <span className="pw-num text-[10px] text-muted-foreground block truncate">
                                {hide ? "••••" : formatPlanPrice(m.inflow - m.outflow)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {insights.categories.length > 0 && (
                      <div className="pt-2.5 border-t border-border/60 space-y-2">
                        <span className="pw-label block">TOP SPENDING CATEGORIES</span>
                        <div className="space-y-1.5">
                          {insights.categories.map((cat) => (
                            <div key={cat.name} className="space-y-1">
                              <div className="flex items-center justify-between text-xs gap-2">
                                <span className="font-medium text-foreground truncate">
                                  {cat.name}
                                </span>
                                <span className="pw-num text-muted-foreground shrink-0">
                                  {hide ? "••••" : formatPlanPrice(cat.amount)} ({cat.sharePct}%)
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-pill bg-muted overflow-hidden">
                                <div
                                  className="h-full rounded-pill bg-brand-500"
                                  style={{ width: `${Math.min(100, cat.sharePct)}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Highlights (Full text wrap, zero truncation, single-sign percentages) */}
                  <div className="pw-panel p-3.5 space-y-2.5">
                    <span className="pw-label block">PERFORMANCE HIGHLIGHTS</span>
                    <div className="space-y-2">
                      {insights.highlights.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-panel border border-border/60 bg-background/40 px-3 py-2.5 flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className={cn(
                                "h-2 w-2 rounded-pill mt-1.5 shrink-0",
                                TONE_DOT[item.tone] || "bg-muted-foreground",
                              )}
                            />
                            <p className="text-xs text-foreground leading-relaxed">
                              {item.text}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "pw-chip pw-num font-bold shrink-0 text-[11px]",
                              item.isPositive
                                ? "text-brand-400 border-brand-400/25 bg-brand-tint"
                                : "text-destructive border-destructive/25 bg-destructive/10",
                            )}
                          >
                            {item.badge}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="pw-panel p-4 flex items-center justify-center text-center">
                    <p className="text-xs text-muted-foreground leading-relaxed max-w-sm">
                      Your 3-month payment flow breakdown and category insights will appear automatically after your first wallet deposit, transfer, or bill payment.
                    </p>
                  </div>
                  <div className="pw-panel p-3.5 space-y-2">
                    <span className="pw-label block">PERFORMANCE HIGHLIGHTS</span>
                    {insights.highlights.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-panel border border-border/60 bg-background/40 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <span
                            className={cn(
                              "h-2 w-2 rounded-pill mt-1.5 shrink-0",
                              TONE_DOT[item.tone] || "bg-muted-foreground",
                            )}
                          />
                          <p className="text-xs text-foreground leading-relaxed">
                            {item.text}
                          </p>
                        </div>
                        <span className="pw-chip pw-num font-bold shrink-0 text-[11px]">
                          {item.badge}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </div>
        </div>
      </div>
    </Card>
  );
}
