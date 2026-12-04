/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { Check, ArrowRight } from "lucide-react";
import ScrollFadeUp from "./ScrollFadeUp";
import { Link } from "react-router-dom";

export default function AppShowcase() {
  return (
    <section
      id="app-showcase"
      className="py-24 bg-[#040806] border-b border-white/[0.07] relative overflow-hidden"
    >
      {/* Background radial glow specifically behind the phone */}
      <div className="absolute top-1/2 left-1/3 -translate-y-1/2 w-[560px] h-[560px] rounded-full bg-emerald-500/8 blur-[140px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-6 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-14 items-center">
          {/* Left: Static Figma Smartphone Mockup + Floating Entrepreneur Glass Vignette */}
          <div className="lg:col-span-5 flex flex-col sm:block items-center relative order-2 lg:order-1">
            <ScrollFadeUp className="relative w-full max-w-[330px] mx-auto">
              {/* Outer Phone Frame (290x644 inner viewport matches 360:800 ratio) */}
              <div className="relative mx-auto w-[306px] h-[660px] bg-[#040806] border-[8px] border-[#111C17] rounded-[42px] shadow-[0_32px_90px_-20px_rgba(16,185,129,0.28)] overflow-hidden">
                <picture className="block w-full h-full">
                  <source
                    srcSet="/mockups/PayWaka-Dashboard-Screen-Demo@2x.webp"
                    type="image/webp"
                  />
                  <img
                    src="/mockups/PayWaka-Dashboard-Screen-Demo@3x.png"
                    alt="PayWaka dashboard showing wallet balance, points and services"
                    width="290"
                    height="644"
                    loading="lazy"
                    className="block w-full h-full object-cover"
                  />
                </picture>
              </div>

              {/* Floating Editorial Lifestyle Card (Desktop/Tablet) */}
              <div className="hidden sm:block absolute -bottom-5 -right-8 w-44 rounded-2xl overflow-hidden border border-white/15 bg-[#07110C]/85 backdrop-blur-2xl p-1.5 shadow-[0_24px_56px_-12px_rgba(0,0,0,0.85)] z-20">
                <div className="relative aspect-[4/5] rounded-xl overflow-hidden">
                  <img
                    src="/landing/showcase-entrepreneur.jpg"
                    alt="Nigerian entrepreneur managing instant PayWaka payments on his phone"
                    className="w-full h-full object-cover object-top"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#040806]/90 via-transparent to-transparent pointer-events-none" />
                  <div className="absolute bottom-2 inset-x-2.5 text-left">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-300 block">
                      Early Access PWA
                    </span>
                    <span className="text-[11px] font-bold text-white">
                      Install on any phone
                    </span>
                  </div>
                </div>
              </div>
            </ScrollFadeUp>

            {/* Mobile Portrait Pill Card */}
            <div className="sm:hidden mt-5 pw-glass-hero p-2.5 flex items-center gap-3 w-full max-w-[306px]">
              <img
                src="/landing/showcase-entrepreneur.jpg"
                alt="Nigerian entrepreneur using PayWaka"
                className="w-12 h-12 rounded-xl object-cover object-top shrink-0"
              />
              <div className="text-left min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">
                  Early Access PWA
                </span>
                <p className="text-xs font-semibold text-white truncate">
                  Installable on any phone
                </p>
              </div>
            </div>
          </div>

          {/* Right: Feature summary list */}
          <div className="lg:col-span-7 flex flex-col justify-center order-1 lg:order-2 text-left">
            <ScrollFadeUp>
              <h2 className="font-display font-extrabold text-3xl sm:text-4xl md:text-5xl tracking-tight text-white mb-6">
                Your everyday wallet, <br />
                <span className="text-emerald-400">built for mobile.</span>
              </h2>
              <p className="text-slate-400 text-base leading-relaxed mb-8">
                Install PayWaka on Android, iOS or desktop as a fast web app. Pay bills, download verifiable receipts, and track every reward in one place.
              </p>

              {/* Bullet List */}
              <div className="flex flex-col gap-5">
                <div className="flex items-start gap-4">
                  <div className="pw-tile w-7 h-7 rounded-full shrink-0 mt-0.5">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-base">
                      Your own account number and free transfers
                    </h4>
                    <p className="text-slate-400 text-sm mt-0.5">
                      Fund with any Nigerian bank transfer, send free PayWaka-to-PayWaka transfers, or withdraw to your bank account with fees shown before you confirm.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="pw-tile w-7 h-7 rounded-full shrink-0 mt-0.5">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-base">
                      Automatic cashback and scannable receipts
                    </h4>
                    <p className="text-slate-400 text-sm mt-0.5">
                      Eligible bills credit your Cashback Vault automatically, and every completed payment includes a printable receipt with a scannable QR code.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="pw-tile w-7 h-7 rounded-full shrink-0 mt-0.5">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-base">
                      Nigerian networks, TV and power billers
                    </h4>
                    <p className="text-slate-400 text-sm mt-0.5">
                      Supports MTN, Airtel, Glo, 9mobile, DStv, GOtv, StarTimes, IKEDC, EKEDC and AEDC.
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Link */}
              <Link
                to="/auth/register"
                className="mt-10 inline-flex items-center gap-2 font-bold text-sm text-emerald-400 hover:text-emerald-300 transition-all group"
              >
                <span>Try the pre-launch web app</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1.5" />
              </Link>
            </ScrollFadeUp>
          </div>
        </div>
      </div>
    </section>
  );
}
