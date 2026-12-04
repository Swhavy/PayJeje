import React from "react";
import { STATS } from "./data";
import ScrollFadeUp from "./ScrollFadeUp";

export default function Stats() {
  return (
    <section className="relative bg-[#050A08]/80 backdrop-blur-xl border-b border-white/[0.07] py-16 sm:py-20 overflow-hidden">
      {/* Centered Ambient Green Glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] h-[420px] rounded-full bg-emerald-500/8 blur-[110px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-6 relative z-10">
        <ScrollFadeUp>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-10 sm:gap-0 max-w-3xl mx-auto items-center">
            {STATS.map((item, idx) => (
              <div
                key={item.label}
                className="flex flex-col items-center text-center sm:px-6 relative group"
              >
                <span className="font-display font-extrabold text-3xl sm:text-4xl md:text-5xl text-emerald-400 mb-2 tracking-tight tabular-nums transition-transform duration-300 group-hover:scale-105 block">
                  {item.display}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-300 leading-snug">
                  {item.label}
                </span>
                {idx < STATS.length - 1 && (
                  <div className="hidden sm:block absolute right-0 top-1/4 bottom-1/4 w-px bg-white/[0.08]" />
                )}
              </div>
            ))}
          </div>
        </ScrollFadeUp>
      </div>
    </section>
  );
}
