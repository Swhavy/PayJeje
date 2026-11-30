import { describe, expect, it } from "vitest";
import {
  classifyTransaction,
  computeLedgerStats,
  isTxExcluded,
  isTxPending,
} from "../ledgerStats";

describe("ledgerStats", () => {
  const fixedNow = new Date("2026-11-23T12:00:00Z");

  it("computes zeros cleanly for an empty transaction list", () => {
    const res = computeLedgerStats([], fixedNow);
    expect(res).toEqual({
      totalEarned: 0,
      totalSpent: 0,
      pending: 0,
      cashbackEarned: 0,
      deposits: 0,
      weeklyPoints: 0,
      completedCount: 0,
      pendingCount: 0,
    });
  });

  it("excludes failed, cancelled, and refunded transactions from totals", () => {
    const txns = [
      { id: "1", type: "credit", amount: 5000, status: "SUCCESSFUL", createdAt: "2026-11-20T10:00:00Z" },
      { id: "2", type: "debit", amount: 1200, status: "FAILED", createdAt: "2026-11-21T10:00:00Z" },
      { id: "3", type: "debit", amount: 900, status: "CANCELLED", createdAt: "2026-11-21T11:00:00Z" },
      { id: "4", type: "credit", amount: 1500, status: "REFUNDED", refunded: true, createdAt: "2026-11-21T12:00:00Z" },
    ];
    expect(isTxExcluded(txns[1])).toBe(true);
    expect(isTxExcluded(txns[2])).toBe(true);
    expect(isTxExcluded(txns[3])).toBe(true);

    const res = computeLedgerStats(txns, fixedNow);
    expect(res.totalEarned).toBe(5000);
    expect(res.totalSpent).toBe(0);
    expect(res.completedCount).toBe(1);
  });

  it("separates pending exposure from completed earned/spent and avoids double counting fees", () => {
    const txns = [
      { id: "dep1", type: "inflow", category: "Deposit", amount: 10000.5, status: "SUCCESSFUL", createdAt: "2026-11-18T10:00:00Z" },
      { id: "cb1", type: "credit", category: "Cashback", amount: 150.25, status: "completed", pointsEarned: 35, createdAt: "2026-11-22T10:00:00Z" },
      { id: "w1", type: "outflow", category: "Withdrawal", amount: 2500, totalDebit: 2510, status: "SUCCESSFUL", createdAt: "2026-11-19T10:00:00Z" },
      { id: "f1", type: "outflow", category: "Fee", amount: 10, isProcessorFeeSlip: true, parentTxRef: "w1", status: "SUCCESSFUL", createdAt: "2026-11-19T10:00:00Z" },
      { id: "p1", type: "outflow", category: "Bill", amount: 750, status: "PENDING", createdAt: "2026-11-23T09:00:00Z" },
    ];

    expect(isTxPending(txns[4])).toBe(true);
    expect(classifyTransaction(txns[0])).toBe("inflow");
    expect(classifyTransaction(txns[3])).toBe("outflow");

    const res = computeLedgerStats(txns, fixedNow);
    expect(res.totalEarned).toBe(10150.75);
    expect(res.deposits).toBe(10000.5);
    expect(res.cashbackEarned).toBe(150.25);
    expect(res.totalSpent).toBe(2510);
    expect(res.pending).toBe(750);
    expect(res.weeklyPoints).toBe(35);
    expect(res.completedCount).toBe(4);
    expect(res.pendingCount).toBe(1);
  });
});
