import React from "react";
import { Check, Sparkles } from "lucide-react";
import { PRELAUNCH_PILLARS } from "./data";
import ScrollFadeUp from "./ScrollFadeUp";

export default function Testimonials() {
  return (
    <section
      id="early-access"
      className="py-24 bg-[#050A08] border-b border-white/[0.06] relative overflow-hidden"
    >
      {/* Decorative Blur Backgrounds */}
      <div className="absolute top-1/4 right-0 w-[450px] h-[450px] rounded-full bg-[#10B981]/[0.05] blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 left-0 w-[450px] h-[450px] rounded-full bg-teal-400/[0.04] blur-[120px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-6 relative z-10">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-16 flex flex-col items-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-xs font-bold tracking-wider text-emerald-400 uppercase mb-4">
            <Sparkles className="w-3.5 h-3.5" /> PRELAUNCH TRANSPARENCY
          </div>
          <h2 className="font-display font-extrabold text-3xl sm:text-4xl md:text-5xl tracking-tight text-white">
            What&apos;s live today, <br />
            <span className="text-emerald-400">and what&apos;s next.</span>
          </h2>
          <p className="text-slate-400 text-sm sm:text-base leading-relaxed mt-4">
            PayWaka is in active prelaunch — free for every user with no paid subscriptions. Here is an honest look at what works right now and what is rolling out next.
          </p>
        </div>

        {/* 3-Column Glassmorphic Prelaunch Pillars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {PRELAUNCH_PILLARS.map((pillar, index) => {
            const badgeCls =
              pillar.tone === "emerald"
                ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                : pillar.tone === "amber"
                  ? "bg-amber-500/15 border-amber-400/35 text-amber-300"
                  : "bg-white/[0.06] border-white/[0.15] text-slate-300";

            return (
              <ScrollFadeUp key={pillar.id} delay={index * 100} className="flex">
                <div className="w-full p-6 sm:p-7 rounded-[24px] bg-white/[0.035] border border-white/[0.09] backdrop-blur-2xl shadow-[0_24px_56px_-16px_rgba(0,0,0,0.65)] flex flex-col justify-between transition-all duration-300 hover:border-emerald-400/35 hover:bg-white/[0.05] text-left">
                  <div>
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[10px] font-extrabold uppercase tracking-wider mb-5 ${badgeCls}`}
                    >
                      {pillar.badge}
                    </span>

                    <h3 className="font-display font-extrabold text-xl text-white mb-2">
                      {pillar.title}
                    </h3>
                    <p className="text-slate-400 text-xs sm:text-sm leading-relaxed mb-6">
                      {pillar.summary}
                    </p>

                    <hr className="border-white/[0.08] mb-5" />

                    <ul className="space-y-3.5">
                      {pillar.items.map((item) => (
                        <li key={item} className="flex items-start gap-2.5">
                          <div className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                            <Check className="w-3 h-3" />
                          </div>
                          <span className="text-slate-200 text-xs sm:text-sm leading-snug">
                            {item}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </ScrollFadeUp>
            );
          })}
        </div>
      </div>
    </section>
  );
}
