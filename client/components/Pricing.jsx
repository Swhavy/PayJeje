import React from "react";
import { Check, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import ScrollFadeUp from "./ScrollFadeUp";

const FEE_SCHEDULE = [
  {
    name: "Wallet Funding & P2P",
    badge: "NO DEPOSIT FEE",
    priceLabel: "₦0",
    unit: "PayWaka deposit & P2P fee",
    description:
      "Fund your dedicated virtual account via bank transfer and send instant wallet-to-wallet P2P transfers.",
    features: [
      "₦0 PayWaka fee on virtual account deposits",
      "₦0 fee on PayWaka-to-PayWaka (P2P) transfers",
      "Deposits exceeding your KYC tier limit auto-reverse to sender",
      "No monthly or subscription charges",
    ],
    highlighted: false,
  },
  {
    name: "Bank Transfer Withdrawals",
    badge: "TRANSPARENT TIERS",
    priceLabel: "₦10 – ₦50",
    unit: "per NIP bank transfer",
    description:
      "Clear processor fees displayed upfront on every withdrawal confirmation screen before you enter your PIN.",
    features: [
      "₦10 for transfers up to ₦5,000",
      "₦25 for transfers from ₦5,001 to ₦50,000",
      "₦50 for transfers above ₦50,000",
      "Failed transfers refund principal + fee automatically",
    ],
    highlighted: true,
  },
  {
    name: "Airtime, Data & Utility Bills",
    badge: "INSTANT CASHBACK",
    priceLabel: "₦0 – ₦50",
    unit: "service fee by bill type",
    description:
      "Pay everyday Nigerian utility bills and earn automatic Cashback Vault rewards and PayWaka Points.",
    features: [
      "₦0 service fee on Airtime, Mobile Data & Cable TV",
      "Electricity service fee: ₦50 (₦1,000–₦5,999) · ₦30 (₦6,000+)",
      "Instant cashback on Airtime (up to 3%), Data, Cable TV & Electricity (₦20+)",
      "Verifiable QR receipts on every completed payment",
    ],
    highlighted: false,
  },
];

const KYC_TIER_LIMITS = [
  {
    tier: "Tier 0 (Unverified)",
    requirement: "Email verified only (no BVN yet)",
    single: "Blocked",
    daily: "Blocked",
    maxBal: "₦0",
  },
  {
    tier: "Tier 1",
    requirement: "Verified BVN + basic bio details (18+)",
    single: "₦50,000",
    daily: "₦300,000",
    maxBal: "₦300,000",
  },
  {
    tier: "Tier 2",
    requirement: "BVN + NIN + Gov ID + verified address",
    single: "₦200,000",
    daily: "₦500,000",
    maxBal: "₦500,000",
  },
  {
    tier: "Tier 3",
    requirement: "Tier 2 + utility bill + ID/liveness check",
    single: "Up to merchant cap",
    daily: "₦5,000,000+",
    maxBal: "No hard cap",
  },
];

export default function Pricing() {
  return (
    <section
      id="pricing"
      className="py-24 bg-[#040806] border-b border-white/[0.06] relative overflow-hidden"
    >
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[550px] h-[550px] rounded-full bg-[#10B981]/[0.05] blur-[140px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-6 relative z-10">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto mb-16 flex flex-col items-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-xs font-bold tracking-wider text-emerald-400 uppercase mb-4">
            PRICING &amp; ACCOUNT LIMITS
          </div>
          <h2 className="font-display font-extrabold text-3xl sm:text-4xl md:text-5xl tracking-tight text-white">
            Transparent fees. <br />
            <span className="text-emerald-400">No hidden surprises.</span>
          </h2>
          <p className="text-slate-400 text-sm sm:text-base leading-relaxed mt-4">
            Free to join with no monthly subscriptions. Every withdrawal fee, bill fee, and CBN KYC account limit is shown clearly before you transact.
          </p>
        </div>

        {/* Fee Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-stretch mb-14">
          {FEE_SCHEDULE.map((item, index) => (
            <ScrollFadeUp key={item.name} delay={index * 80} className="flex">
              <div
                className={`w-full p-8 rounded-[24px] backdrop-blur-2xl flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 ${
                  item.highlighted
                    ? "bg-gradient-to-br from-[#0A1E15]/95 via-[#07150F]/95 to-[#050C09]/95 border border-emerald-400/50 shadow-[0_24px_60px_-15px_rgba(16,185,129,0.22)] relative"
                    : "bg-white/[0.035] border border-white/[0.09] hover:border-emerald-400/30 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.65)]"
                }`}
              >
                <span className="inline-flex self-start px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-[10px] font-black uppercase tracking-wider text-emerald-400 mb-4">
                  {item.badge}
                </span>

                <div>
                  <h3 className="font-display font-extrabold text-xl text-white mb-2 text-left">
                    {item.name}
                  </h3>
                  <p className="text-slate-400 text-xs leading-relaxed mb-6 text-left">
                    {item.description}
                  </p>

                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mb-6 text-left">
                    <span className="font-display font-extrabold text-3xl sm:text-4xl text-white tabular-nums whitespace-nowrap shrink-0">
                      {item.priceLabel}
                    </span>
                    <span className="text-slate-400 text-xs font-semibold">
                      {item.unit}
                    </span>
                  </div>

                  <hr className="border-white/[0.08] mb-6" />

                  <ul className="flex flex-col gap-3.5 text-left">
                    {item.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-3">
                        <div className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                          <Check className="w-3 h-3" />
                        </div>
                        <span className="text-slate-200 text-xs sm:text-sm leading-snug">
                          {feature}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8">
                  <Link
                    to="/auth/register"
                    className={`w-full py-3 rounded-xl font-bold text-sm tracking-wide transition-all flex items-center justify-center ${
                      item.highlighted
                        ? "bg-[#10B981] hover:bg-[#34D399] text-[#02261E] shadow-lg shadow-emerald-500/20"
                        : "bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-white"
                    }`}
                  >
                    Create Free Account
                  </Link>
                </div>
              </div>
            </ScrollFadeUp>
          ))}
        </div>

        {/* CBN KYC Tier Limits Table */}
        <ScrollFadeUp delay={120}>
          <div className="rounded-[24px] bg-white/[0.03] border border-white/[0.09] p-6 sm:p-8 backdrop-blur-2xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
              <div>
                <h3 className="font-display font-extrabold text-lg sm:text-xl text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>CBN KYC Account Tiers &amp; Limits</span>
                </h3>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Virtual accounts are issued only after Tier 1 BVN verification in compliance with CBN rules.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <Link to="/terms" className="text-emerald-400 hover:underline font-semibold">
                  Terms &amp; Conditions
                </Link>
                <Link to="/refund-policy" className="text-emerald-400 hover:underline font-semibold">
                  Refund Policy
                </Link>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-3 pr-4 font-bold">KYC Tier</th>
                    <th className="py-3 px-4 font-bold">Verification Required</th>
                    <th className="py-3 px-4 font-bold">Single Tx Limit</th>
                    <th className="py-3 px-4 font-bold">Daily Limit</th>
                    <th className="py-3 pl-4 font-bold">Max Wallet Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs sm:text-sm">
                  {KYC_TIER_LIMITS.map((row) => (
                    <tr key={row.tier}>
                      <td className="py-3.5 pr-4 font-bold text-white whitespace-nowrap">{row.tier}</td>
                      <td className="py-3.5 px-4 text-slate-300">{row.requirement}</td>
                      <td className="py-3.5 px-4 text-emerald-400 font-semibold tabular-nums whitespace-nowrap">{row.single}</td>
                      <td className="py-3.5 px-4 text-slate-200 font-semibold tabular-nums whitespace-nowrap">{row.daily}</td>
                      <td className="py-3.5 pl-4 text-slate-200 font-semibold tabular-nums whitespace-nowrap">{row.maxBal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </ScrollFadeUp>
      </div>
    </section>
  );
}
