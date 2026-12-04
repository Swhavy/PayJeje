/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { KYC_TIERS } from "@shared/kycTiers";

export const SHOW_SETTLEMENT_LOGOS = false;

export const BILLER_LOGOS = [
  "MTN",
  "Airtel",
  "Glo",
  "9mobile",
  "DStv",
  "GOtv",
  "StarTimes",
  "IKEDC",
  "EKEDC",
  "AEDC",
];

export const SETTLEMENT_LOGOS = ["Wema Bank", "Flutterwave"];

export const PARTNERS = SHOW_SETTLEMENT_LOGOS
  ? [...BILLER_LOGOS, ...SETTLEMENT_LOGOS]
  : BILLER_LOGOS;

export const TIER_1_LIMITS = KYC_TIERS[1];

export const FEE_SCHEDULE = [
  {
    name: "Wallet funding and P2P",
    badge: "₦0",
    priceLabel: "₦0",
    unit: "deposit and P2P fee",
    description:
      "Fund your account by bank transfer or send money to another PayWaka user.",
    features: [
      "₦0 PayWaka fee on deposits",
      "₦0 fee on transfers to other PayWaka users",
      "Deposits over your tier limit reverse automatically",
    ],
    highlighted: false,
  },
  {
    name: "Bank withdrawals",
    badge: "₦10 – ₦50",
    priceLabel: "₦10 – ₦50",
    unit: "per bank transfer",
    description:
      "Move money to any Nigerian bank account with the fee shown before you enter your PIN.",
    features: [
      "₦10 for transfers up to ₦5,000",
      "₦25 for transfers from ₦5,001 to ₦50,000",
      "₦50 for transfers above ₦50,000",
    ],
    highlighted: true,
  },
  {
    name: "Airtime, data and bills",
    badge: "₦0 – ₦50",
    priceLabel: "₦0 – ₦50",
    unit: "service fee by bill type",
    description:
      "Pay everyday bills and earn cashback into your Cashback Vault plus PayWaka points.",
    features: [
      "₦0 service fee on airtime, data and cable TV",
      "Electricity service fee: ₦50 (₦1,000 to ₦5,999) or ₦30 (₦6,000+)",
      "Instant cashback on airtime (up to 3%), data, cable TV and electricity",
    ],
    highlighted: false,
  },
];

export const STATS = [
  { display: "₦0", label: "₦0 fee on deposits, airtime and data" },
  { display: "Up to 3%", label: "Up to 3% back on airtime" },
];

export const STEPS = [
  {
    id: "step-1",
    number: "01",
    title: "Sign up",
    description: "Takes about a minute. All you need is an email.",
  },
  {
    id: "step-2",
    number: "02",
    title: "Verify your BVN",
    description:
      "Once wallets open, a quick BVN check gets you your own account number.",
  },
  {
    id: "step-3",
    number: "03",
    title: "Pay and earn",
    description:
      "Pay your bills as usual. Cashback and points add up on their own.",
  },
];

export const PRELAUNCH_PILLARS = [
  {
    id: "live-now",
    badge: "Live now",
    tone: "emerald",
    title: "Live now",
    summary: "Available right away when you join early access.",
    items: [
      "Account sign-up",
      "Meal coupons",
      "Points",
      "Daily check-in streaks",
      "Referrals",
    ],
  },
  {
    id: "opens-at-launch",
    badge: "Opens at launch",
    tone: "amber",
    title: "Opens at launch",
    summary: "Switching on once BVN verification goes live.",
    items: [
      "Wallet and account number",
      "Airtime, data, TV and electricity",
      "Bank withdrawals",
      "Free PayWaka transfers",
    ],
  },
  {
    id: "coming-later",
    badge: "Coming later",
    tone: "neutral",
    title: "Coming later",
    summary: "Next up after our FUTO launch.",
    items: [
      "Paid surveys and video tasks",
      "More food partners",
      "Mobile app store versions",
    ],
  },
];

export const TESTIMONIALS = [];

export const PRICING_TIERS = [];
