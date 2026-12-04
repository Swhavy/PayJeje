import React from "react";
import { Link } from "react-router-dom";
import { Facebook, Instagram, Send, Twitter, Shield, Heart } from "lucide-react";
import {
  REGISTERED_COMPANY_NAME,
  REGISTERED_RC_NUMBER,
  REGISTERED_ADDRESS,
  PAYWAKA_SUPPORT_EMAIL,
} from "@/content/companyInfo";

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-[#040806] border-t border-white/[0.07] pt-20 pb-8 relative overflow-hidden">
      {/* Subtle bottom-right green light glow */}
      <div className="absolute bottom-0 right-0 w-72 h-72 rounded-full bg-[#10B981]/[0.05] blur-[90px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-6 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-12 lg:gap-8 mb-16">
          {/* Logo & Tagline column */}
          <div className="lg:col-span-2 flex flex-col items-start text-left">
            <button
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="flex items-center gap-3 mb-6 group cursor-pointer"
            >
              <img
                src="/logo.png"
                alt="PayWaka Logo"
                className="h-9 w-9 object-contain shrink-0 transition-transform duration-300 group-hover:scale-105"
              />
              <span className="font-display font-black text-xl tracking-tight text-white">
                Pay<span className="text-emerald-400">Waka</span>
              </span>
            </button>
            <p className="text-slate-400 text-sm leading-relaxed max-w-sm mb-4">
              PayWaka is a Nigerian digital wallet, utility bill payment, and cashback rewards platform operated by{" "}
              <span className="text-slate-200 font-medium">{REGISTERED_COMPANY_NAME}</span>
              {REGISTERED_RC_NUMBER ? ` (${REGISTERED_RC_NUMBER})` : ""}.
            </p>
            {REGISTERED_ADDRESS && (
              <p className="text-slate-500 text-xs leading-relaxed max-w-sm mb-6">
                {REGISTERED_ADDRESS}
              </p>
            )}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-emerald-400/20 text-xs font-semibold text-emerald-400 backdrop-blur-xl">
              <Shield className="w-3.5 h-3.5" /> BVN-Verified Wallets · PIN &amp; 2FA Protected
            </div>
          </div>

          {/* Column 1: Product */}
          <div className="text-left">
            <h4 className="text-white font-bold text-sm tracking-wide uppercase mb-6">Product</h4>
            <ul className="flex flex-col gap-3.5">
              <li><a href="/#features" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Bill Payments</a></li>
              <li><a href="/#pricing" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Pricing &amp; Limits</a></li>
              <li><a href="/#features" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Cashback &amp; Points</a></li>
              <li><a href="/#app-showcase" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Web App (PWA)</a></li>
            </ul>
          </div>

          {/* Column 2: Legal */}
          <div className="text-left">
            <h4 className="text-white font-bold text-sm tracking-wide uppercase mb-6">Legal</h4>
            <ul className="flex flex-col gap-3.5">
              <li><Link to="/terms" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Terms &amp; Conditions</Link></li>
              <li><Link to="/privacy" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Privacy Policy</Link></li>
              <li><Link to="/refund-policy" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Refund Policy</Link></li>
              <li><Link to="/fees" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Fee Schedule</Link></li>
            </ul>
          </div>

          {/* Column 3: Account */}
          <div className="text-left">
            <h4 className="text-white font-bold text-sm tracking-wide uppercase mb-6">Account</h4>
            <ul className="flex flex-col gap-3.5">
              <li><Link to="/auth/register" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Create Account</Link></li>
              <li><Link to="/auth/login" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Sign In</Link></li>
              <li><a href="/#how-it-works" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">How It Works</a></li>
              <li><a href="/#partners" className="text-sm text-slate-400 hover:text-emerald-400 transition-colors">Supported billers</a></li>
            </ul>
          </div>

          {/* Column 4: Connect */}
          <div className="text-left">
            <h4 className="text-white font-bold text-sm tracking-wide uppercase mb-6">Connect</h4>
            <ul className="flex flex-col gap-3.5">
              <li>
                <a
                  href={`mailto:${PAYWAKA_SUPPORT_EMAIL}`}
                  className="text-sm text-slate-400 hover:text-emerald-400 transition-colors break-all"
                >
                  {PAYWAKA_SUPPORT_EMAIL}
                </a>
              </li>
              {REGISTERED_ADDRESS && (
                <li><span className="text-xs text-slate-400 leading-relaxed block">{REGISTERED_ADDRESS}</span></li>
              )}
            </ul>
          </div>
        </div>

        <hr className="border-white/[0.08] mb-8" />

        {/* Bottom bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="text-xs text-slate-400 text-center sm:text-left">
            <span>
              © {currentYear} {REGISTERED_COMPANY_NAME}
              {REGISTERED_RC_NUMBER ? ` (${REGISTERED_RC_NUMBER})` : ""}. All rights reserved.
            </span>
          </div>

          <div className="text-xs text-slate-400 flex items-center gap-1.5 bg-white/[0.03] px-3 py-1.5 rounded-lg border border-white/[0.07]">
            <span>Made with</span>
            <Heart className="w-3.5 h-3.5 text-emerald-400 fill-emerald-400 animate-pulse" />
            <span>in Nigeria</span>
          </div>

          {/* Social Icons */}
          <div className="flex items-center gap-4">
            <a
              href="#"
              className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-slate-400 hover:text-emerald-400 hover:border-emerald-400/35 hover:shadow-[0_0_15px_rgba(16,185,129,0.2)] transition-all cursor-pointer"
              aria-label="Follow us on Twitter"
            >
              <Twitter className="w-4 h-4" />
            </a>
            <a
              href="#"
              className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-slate-400 hover:text-emerald-400 hover:border-emerald-400/35 hover:shadow-[0_0_15px_rgba(16,185,129,0.2)] transition-all cursor-pointer"
              aria-label="Follow us on Instagram"
            >
              <Instagram className="w-4 h-4" />
            </a>
            <a
              href="#"
              className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-slate-400 hover:text-emerald-400 hover:border-emerald-400/35 hover:shadow-[0_0_15px_rgba(16,185,129,0.2)] transition-all cursor-pointer"
              aria-label="Follow us on Facebook"
            >
              <Facebook className="w-4 h-4" />
            </a>
            <a
              href="#"
              className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-slate-400 hover:text-emerald-400 hover:border-emerald-400/35 hover:shadow-[0_0_15px_rgba(16,185,129,0.2)] transition-all cursor-pointer"
              aria-label="Join our Telegram community"
            >
              <Send className="w-4 h-4" />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
