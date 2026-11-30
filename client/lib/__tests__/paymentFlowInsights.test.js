import { describe, expect, it } from "vitest";
import {
  computePaymentFlowInsights,
  formatSignedPercent,
} from "../paymentFlowInsights";

describe("paymentFlowInsights", () => {
  const refNow = new Date("2026-11-23T12:00:00Z");

  it("formats signed percentages cleanly without double signs (++ or +-)", () => {
    expect(formatSignedPercent(0, true)).toBe("0%");
    expect(formatSignedPercent(25, true)).toBe("+25%");
    expect(formatSignedPercent(18.5, true)).toBe("+18.5%");
    expect(formatSignedPercent(12, false)).toBe("-12%");
    expect(formatSignedPercent(-12, false)).toBe("-12%");
    expect(formatSignedPercent(-12, true)).toBe("-12%");
  });

  it("buckets trailing 3 calendar months and categorizes outflows", () => {
    const txns = [
      // Out-of-window (Aug 2026) — ignored for 3M window (Sep/Oct/Nov)
      { type: "credit", amount: 99999, status: "SUCCESSFUL", createdAt: "2026-08-15T10:00:00Z" },
      // Sep 2026
      { type: "credit", category: "Deposit", amount: 10000, status: "SUCCESSFUL", createdAt: "2026-09-10T10:00:00Z" },
      { type: "debit", category: "Data", title: "MTN 5GB", amount: 1500, status: "SUCCESSFUL", createdAt: "2026-09-12T10:00:00Z" },
      // Oct 2026
      { type: "debit", category: "Airtime", title: "Airtel VTU", amount: 1000, status: "SUCCESSFUL", createdAt: "2026-10-05T10:00:00Z" },
      // Nov 2026
      { type: "credit", category: "Deposit", amount: 15000, status: "SUCCESSFUL", createdAt: "2026-11-02T10:00:00Z" },
      { type: "debit", category: "Data", title: "Glo 10GB", amount: 2500, status: "SUCCESSFUL", createdAt: "2026-11-10T10:00:00Z" },
      { type: "debit", category: "Electricity", title: "IKEDC", amount: 5000, status: "SUCCESSFUL", createdAt: "2026-11-14T10:00:00Z" },
    ];

    const insights = computePaymentFlowInsights(
      txns,
      { pointsChange: 12, pointsIncrease: true, refChange: 25, refIncrease: true },
      refNow,
    );

    expect(insights.hasActivity).toBe(true);
    expect(insights.periodLabel).toBe("Sep – Nov");
    expect(insights.totalInflow).toBe(25000);
    expect(insights.totalOutflow).toBe(10000);
    expect(insights.netFlow).toBe(15000);
    expect(insights.months.map((m) => m.label)).toEqual(["Sep", "Oct", "Nov"]);
    expect(insights.categories[0]).toMatchObject({ name: "Bills & Utilities", amount: 5000, sharePct: 50 });
    expect(insights.highlights.find((h) => h.id === "referrals")?.badge).toBe("+25%");
    expect(insights.highlights.some((h) => h.badge.includes("++"))).toBe(false);
  });

  it("handles empty prelaunch account gracefully", () => {
    const insights = computePaymentFlowInsights([], {}, refNow);
    expect(insights.hasActivity).toBe(false);
    expect(insights.totalInflow).toBe(0);
    expect(insights.totalOutflow).toBe(0);
    expect(insights.netFlow).toBe(0);
    expect(insights.categories).toEqual([]);
  });
});
