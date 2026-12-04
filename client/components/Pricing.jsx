import React from "react";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import ScrollFadeUp from "./ScrollFadeUp";
import { FEE_SCHEDULE, TIER_1_LIMITS } from "./data";

function formatNairaWhole(amount) {
  if (amount === null || typeof amount === "undefined") return "No hard cap";
  return `₦${Number(amount).toLocaleString("en-NG")}`;
}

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
          <h2 className="font-display font-extrabold text-3xl sm:text-4xl md:text-5xl tracking-tight text-white">
            What it costs
          </h2>
          <p className="text-slate-400 text-sm sm:text-base leading-relaxed mt-4">
            Every fee shows on screen before you enter your PIN.
          </p>
        </div>

        {/* Fee Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-stretch mb-10">
          {FEE_SCHEDULE.map((item, index) => (
            <ScrollFadeUp key={item.name} delay={index * 80} className="flex">
              <div
                className={`w-full p-8 rounded-[24px] backdrop-blur-2xl flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 ${
                  item.highlighted
                    ? "bg-gradient-to-br from-[#0A1E15]/95 via-[#07150F]/95 to-[#050C09]/95 border border-emerald-400/50 shadow-[0_24px_60px_-15px_rgba(16,185,129,0.22)] relative"
                    : "bg-white/[0.035] border border-white/[0.09] hover:border-emerald-400/30 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.65)]"
                }`}
              >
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
                    {item.features.slice(0, 3).map((feature) => (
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
              </div>
            </ScrollFadeUp>
          ))}
        </div>

        {/* Single CTA below the three fee cards */}
        <div className="flex justify-center mb-14">
          <Link
            to="/auth/register"
            className="min-h-12 px-7 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#02261E] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-[0_12px_28px_-10px_rgba(16,185,129,0.55)] transition-all duration-300 hover:-translate-y-0.5"
          >
            <span>Join early access</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {/* Tier 1 Account Limits */}
        <ScrollFadeUp delay={120}>
          <div className="rounded-[24px] bg-white/[0.03] border border-white/[0.09] p-6 sm:p-8 backdrop-blur-2xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
              <div>
                <h3 className="font-display font-extrabold text-lg sm:text-xl text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>Starting account limits (Tier 1)</span>
                </h3>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Virtual accounts open after BVN and basic details verification (18+).
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <Link to="/fees" className="text-emerald-400 hover:underline font-semibold">
                  Full fee schedule &amp; tiers
                </Link>
                <Link to="/terms" className="text-slate-300 hover:underline font-semibold">
                  Terms &amp; Conditions
                </Link>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[540px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-xs text-slate-400">
                    <th className="py-3 pr-4 font-bold">Tier</th>
                    <th className="py-3 px-4 font-bold">Requirement</th>
                    <th className="py-3 px-4 font-bold">Single limit</th>
                    <th className="py-3 px-4 font-bold">Daily limit</th>
                    <th className="py-3 pl-4 font-bold">Max wallet balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs sm:text-sm">
                  <tr>
                    <td className="py-3.5 pr-4 font-bold text-white whitespace-nowrap">
                      {TIER_1_LIMITS.label}
                    </td>
                    <td className="py-3.5 px-4 text-slate-300">
                      BVN + basic details (18+)
                    </td>
                    <td className="py-3.5 px-4 text-emerald-400 font-semibold tabular-nums whitespace-nowrap">
                      {formatNairaWhole(TIER_1_LIMITS.singleLimitNaira)}
                    </td>
                    <td className="py-3.5 px-4 text-slate-200 font-semibold tabular-nums whitespace-nowrap">
                      {formatNairaWhole(TIER_1_LIMITS.dailyLimitNaira)}
                    </td>
                    <td className="py-3.5 pl-4 text-slate-200 font-semibold tabular-nums whitespace-nowrap">
                      {formatNairaWhole(TIER_1_LIMITS.maxBalanceNaira)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </ScrollFadeUp>
      </div>
    </section>
  );
}
