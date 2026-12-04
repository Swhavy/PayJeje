import React from "react";
import { PARTNERS } from "./data";

// Marquee logo badges for supported networks and billers
const getBillerLogo = (name) => {
  switch (name) {
    case "MTN":
      return (
        <div className="flex items-center gap-1.5 font-sans font-black tracking-tight text-sm bg-white/[0.06] px-3 py-1.5 rounded-lg border border-white/15">
          <span className="w-2.5 h-2.5 rounded-full bg-yellow-400" />
          <span className="text-white">MTN</span>
        </div>
      );
    case "Airtel":
      return (
        <div className="flex items-center gap-1.5 font-display font-extrabold tracking-tight text-base">
          <span className="w-2 h-2 rounded-full bg-rose-500" />
          <span className="text-white">
            air<span className="text-rose-400">tel</span>
          </span>
        </div>
      );
    case "Glo":
      return (
        <div className="flex items-center gap-1.5 font-display font-extrabold tracking-tight text-sm px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-400/25 text-emerald-300">
          glo
        </div>
      );
    case "9mobile":
      return (
        <div className="flex items-center gap-1.5 font-display font-bold tracking-tight text-sm text-emerald-300">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          9mobile
        </div>
      );
    case "DStv":
      return (
        <div className="font-display font-extrabold tracking-tight text-base text-slate-200">
          DStv
        </div>
      );
    case "GOtv":
      return (
        <div className="font-display font-extrabold tracking-tight text-base text-slate-200">
          GO<span className="text-emerald-400">tv</span>
        </div>
      );
    case "StarTimes":
      return (
        <div className="font-display font-extrabold tracking-tight text-sm px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-sky-300">
          StarTimes
        </div>
      );
    case "IKEDC":
    case "EKEDC":
    case "AEDC":
      return (
        <div className="font-mono font-bold tracking-wider text-xs px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/10 text-slate-200">
          {name} POWER
        </div>
      );
    case "Wema Bank":
      return (
        <div className="font-display font-bold tracking-tight text-sm text-slate-200">
          Wema Bank
        </div>
      );
    case "Flutterwave":
      return (
        <div className="flex items-center gap-1 font-sans font-black tracking-wide text-sm text-[#00a8ff]">
          flutter<span className="text-amber-400">wave</span>
        </div>
      );
    default:
      return <span className="font-semibold text-sm">{name}</span>;
  }
};

export default function Partners() {
  // Duplicate array to ensure continuous marquee loop without blank space
  const loopedBillers = [...PARTNERS, ...PARTNERS, ...PARTNERS];

  return (
    <section
      id="partners"
      className="bg-[#060C09]/90 backdrop-blur-xl border-y border-white/[0.07] py-8 relative overflow-hidden"
    >
      <div className="max-w-7xl mx-auto px-6 mb-4">
        <h3 className="text-center text-sm font-semibold tracking-wide text-slate-300">
          Pay for
        </h3>
      </div>

      {/* Marquee Outer Container with horizontal edge-fade overlay masks */}
      <div className="relative w-full overflow-hidden py-4">
        <div className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#060C09] to-transparent z-10 pointer-events-none" />
        <div className="absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-[#060C09] to-transparent z-10 pointer-events-none" />

        <div className="flex w-max items-center gap-16 animate-marquee hover:[animation-play-state:paused] cursor-pointer">
          {loopedBillers.map((name, index) => (
            <div
              key={`${name}-${index}`}
              className="text-white/50 hover:text-white transition-all duration-300 transform hover:scale-105 select-none flex items-center justify-center shrink-0"
              title={name}
            >
              {getBillerLogo(name)}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
