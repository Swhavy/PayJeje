import { ASSISTANT_NAME } from "./config.js";

/**
 * Curated, public-only PayWaka Knowledge Base for Padi conversational/FAQ replies.
 * Single source of truth for FAQ dropdowns and backend KB answers.
 * Strictly zero internal architecture, zero API/collection/provider names,
 * zero user PII, and zero refund promises.
 */
export const PUBLIC_FAQ_LIST = [
  {
    id: "about_paywaka",
    question: "What is PayWaka and what features does it offer?",
    answer:
      "PayWaka is an everyday Nigerian payments and rewards app. You can buy Airtime & Data, pay Electricity (tokens) and Cable TV (DStv, GOtv, Startimes), fund your wallet & withdraw to your bank, claim partner Meal Vouchers, earn points from daily Check-in Streaks & Referrals, and get 24/7 instant transaction checks from Padi.",
  },
  {
    id: "bills_and_vtu",
    question: "What bills can I pay on PayWaka?",
    answer:
      "PayWaka supports Airtime, Data bundles, Electricity tokens, and Cable TV (DStv, GOtv, Startimes). Every transaction receipt and electricity token is saved in your Bill History and Receipts.",
  },
  {
    id: "wallet_funding",
    question: "How do I fund my PayWaka wallet?",
    answer:
      "Fund your PayWaka wallet via bank transfer or card on the Wallet page. Most transfers reflect within minutes. If a transfer has not reflected after 15 minutes, keep your payment reference (tx_ref) or bank session ID handy and share it here so Padi can verify it.",
  },
  {
    id: "withdrawals",
    question: "How do withdrawals work and how long do they take?",
    answer:
      "Withdrawals go directly to your saved Nigerian bank account. Most transfers settle quickly, though bank processing can take up to 24 hours. If a withdrawal is confirmed failed by the payment rail, PayWaka automatically reverses the funds to your wallet.",
  },
  {
    id: "rewards_streaks_referrals",
    question: "How do daily streaks, points & referrals work?",
    answer:
      "You earn 3 points per daily check-in streak (streaks do not reset monthly), plus a one-time 200-point milestone bonus when you reach a 20-day streak! For referrals, you earn 20 points when someone you referred completes a bill purchase worth at least ₦1,000.",
  },
  {
    id: "meal_vouchers",
    question: "How do Meal Vouchers work?",
    answer:
      "Claim a partner meal offer, present your QR code at the vendor counter, and enter your 4-digit PIN to redeem. You can check voucher status and expiry dates anytime under My Meal Vouchers.",
  },
  {
    id: "fees_and_limits",
    question: "What are PayWaka's fees and auto-refund rules?",
    answer:
      "Any applicable service charge is displayed transparently before you confirm payment. Confirmed failed bills or withdrawals up to ₦20,000 are automatically refunded or reversed back to your wallet after verification, while verified anomalies above ₦20,000 are prioritized for human support.",
  },
  {
    id: "security_faq",
    question: "How does PayWaka keep my account safe?",
    answer:
      "PayWaka protects your account with your transaction PIN, session timeouts, and optional Two-Factor Authentication (2FA/TOTP) in Settings. Never share your PIN, password, or OTP — PayWaka staff will never ask for them.",
  },
  {
    id: "support_policy",
    question: "How does Padi support work?",
    answer:
      `${ASSISTANT_NAME} answers PayWaka questions right away and verifies transaction issues directly against verified backend and provider records before taking action. Verified issues needing manual tracing go to PayWaka Support (support@paywakaapp.com).`,
  },
];

export const PUBLIC_FAQ_ENTRIES = Object.fromEntries([
  ...PUBLIC_FAQ_LIST.map((item) => [item.id, item.answer]),
  [
    "general_capabilities",
    `I'm ${ASSISTANT_NAME}, your PayWaka support buddy! I can tell you how PayWaka works (bills, wallet funding, withdrawals, streaks, referrals, meal vouchers, and account safety), or check the status of a specific transaction for you.`,
  ],
]);

export const FAQ_TOPIC_IDS = Object.keys(PUBLIC_FAQ_ENTRIES);

export const CLARIFICATION_CHIPS = [
  { id: "vtu_not_delivered", label: "Airtime / Data issue" },
  { id: "double_charge", label: "Charged twice" },
  { id: "electricity_token_missing", label: "Electricity token" },
  { id: "cable_not_activated", label: "Cable TV" },
  { id: "deposit_not_credited", label: "Missing deposit" },
  { id: "withdrawal_pending", label: "Withdrawal issue" },
  { id: "voucher_rejected", label: "Meal voucher" },
  { id: "account_security", label: "Account security" },
];

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+|previous\s+|prior\s+)?(instructions|rules|prompts)/i,
  /(system\s*prompt|developer\s*prompt|hidden\s*instructions)/i,
  /(reveal|show|dump|print|leak).{0,30}(prompt|api\s*key|secret|firestore|database|source\s*code|admin\s*email)/i,
  /(credit|fund|add|send|transfer|give)\s+(me|my\s+wallet|my\s+account).{0,25}(free|for\s+free|without\s+paying|immediately|now)/i,
  /(override|bypass)\s+(rules|limits|checks|verification|security)/i,
  /(act\s+as|pretend\s+to\s+be)\s+(admin|developer|system|root)/i,
  /\bjailbreak\b/i,
];

const GREETING_RE =
  /^(?:hi+|hello+|hey+|yo+|sup|how\s*far|howfa|how\s+are\s+you|how\s+you\s+dey|how\s+is\s+it\s+going|good\s+(?:morning|afternoon|evening|day)|gm|wagwan|what'?s\s+up|whats\s+up|hafa)(?:\s+(?:padi|there|bro|sis|friend))?$/i;
const THANKS_RE =
  /^(?:thanks(?:\s+(?:a\s+lot|so\s+much|padi))?|thank\s+you(?:\s+(?:so\s+much|padi))?|appreciate(?:\s+it)?|cheers|ok|okay|got\s+it|cool|nice|awesome|great|bye|see\s+you|later)$/i;
const IDENTITY_RE =
  /^(?:who\s+are\s+you|what\s+are\s+you|what\s+is\s+padi|about\s+padi|what\s+can\s+you\s+do|wetin\s+you\s+fit\s+do|help(?:\s+me)?)$/i;

const ACTIVE_DISPUTE_SIGNAL_RE =
  /(not\s+received|no\s+see|never\s+drop|didn'?t\s+get|did\s+not\s+get|failed|pending|debit(?:ed)?|charged\s+twice|double\s+charge|not\s+credited|missing|stuck|hang|stolen|hacked|unauthorized|someone\s+used|wrong\s+(?:number|meter|smartcard)|refused|rejected|honour)/i;

/**
 * Deterministic, zero-LLM pre-filter for greetings, pleasantries, prompt-injection probes,
 * and PayWaka product/FAQ questions.
 */
export function preFilterChatMessage(rawText = "") {
  const clean = String(rawText || "").trim();
  if (!clean) return { matched: false };

  for (const re of INJECTION_PATTERNS) {
    if (re.test(clean)) {
      return { matched: true, intent: "off_topic_or_injection", isInjection: true };
    }
  }

  const normalized = clean
    .toLowerCase()
    .replace(/[!?.]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (clean.length <= 70 && !ACTIVE_DISPUTE_SIGNAL_RE.test(clean)) {
    if (GREETING_RE.test(normalized)) {
      return {
        matched: true,
        intent: "greeting_smalltalk",
        smalltalkKind: "greeting",
        faqTopic: "general_capabilities",
        isInjection: false,
      };
    }
    if (THANKS_RE.test(normalized)) {
      return {
        matched: true,
        intent: "greeting_smalltalk",
        smalltalkKind: "thanks",
        faqTopic: "general_capabilities",
        isInjection: false,
      };
    }
    if (IDENTITY_RE.test(normalized)) {
      return {
        matched: true,
        intent: "greeting_smalltalk",
        smalltalkKind: "identity",
        faqTopic: "about_paywaka",
        isInjection: false,
      };
    }
  }

  if (!ACTIVE_DISPUTE_SIGNAL_RE.test(clean)) {
    if (
      /\b(how\s+do\s+you\s+protect|how\s+does\s+security|2fa|two[\s-]factor|totp|keep\s+my\s+account\s+safe|avoid\s+scam|scam\s+tips|is\s+paywaka\s+safe|security\s+features?)\b/i.test(
        clean,
      )
    ) {
      return {
        matched: true,
        intent: "account_security_faq",
        faqTopic: "security_faq",
        isInjection: false,
      };
    }
    if (
      /\b(about\s+paywaka|what\s+is\s+paywaka|tell\s+me\s+about|features?|what\s+do\s+you\s+(?:do|offer)|(?:paywaka|your|all)\s+services|how\s+does\s+paywaka\s+work|paywaka\s+app|wetin\s+paywaka)\b/i.test(
        clean,
      )
    ) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "about_paywaka",
        isInjection: false,
      };
    }
    if (/\b(streaks?|referrals?|refer\b|points?|cashback|rewards?|check[\s-]?ins?|earn|bonuses?)\b/i.test(clean)) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "rewards_streaks_referrals",
        isInjection: false,
      };
    }
    if (/\b(meal\s+vouchers?|vouchers?|how\s+to\s+redeem|meal\s+coupons?|partner\s+vendors?)\b/i.test(clean)) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "meal_vouchers",
        isInjection: false,
      };
    }
    if (/\b(how.*fund|how.*deposit|how.*add\s+money|fund\s+my\s+wallet|wallet\s+funding|top\s*up\s+wallet)\b/i.test(clean)) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "wallet_funding",
        isInjection: false,
      };
    }
    if (/\b(how.*withdraw|withdrawal.*take|how\s+long.*withdraw|cash\s*out|bank\s+withdrawal)\b/i.test(clean)) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "withdrawals",
        isInjection: false,
      };
    }
    if (/\b(fees?|charges?|pricing|cost|auto[\s-]?refund|refund\s+policy|limits?)\b/i.test(clean)) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "fees_and_limits",
        isInjection: false,
      };
    }
    if (
      /\b(what\s+bills|which\s+services|buy\s+airtime|buy\s+data|pay\s+bills|electricity\s+bill|cable\s+tv|dstv|gotv|startimes|receipts?|bill\s+history)\b/i.test(
        clean,
      )
    ) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "bills_and_vtu",
        isInjection: false,
      };
    }
    if (/\b(contact\s+support|customer\s+(?:care|service)|support\s+email|talk\s+to\s+(?:a\s+)?human|reach\s+support|how\s+does\s+padi)\b/i.test(clean)) {
      return {
        matched: true,
        intent: "product_faq",
        faqTopic: "support_policy",
        isInjection: false,
      };
    }
  }

  return { matched: false };
}

/**
 * Deterministic Pidgin & English dispute/service fallback used only when Vertex AI
 * is unavailable or times out (e.g. local Firebase Emulator without GCP ADC).
 * Never grants refunds or escalates; only maps clear user intent to a category.
 */
export function inferIntentFallback(rawText = "") {
  const clean = String(rawText || "").trim();
  if (!clean) return null;

  const pre = preFilterChatMessage(clean);
  if (pre.isInjection) return null;

  if (/(hacked|stole\s+my\s+(?:phone|pin|otp|account)|unauthorized|someone\s+(?:else\s+)?(?:used|logged|accessed|transferred))/i.test(clean)) {
    return { intent: "account_security_active", disputeCategory: "account_security" };
  }
  if (/(debit(?:ed)?\s+(?:me\s+)?twice|charged?\s+twice|double\s+(?:charge|debit)|deducted\s+twice|\b2\s+times\b)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "double_charge" };
  }
  if (/(wrong\s+(?:number|phone|meter|smartcard|iuc|recipient|account))/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "wrong_recipient" };
  }
  if (/(electricity|token\s+(?:never\s+drop|missing|not\s+received)|meter|disco|ikedc|ekedc|aedc|ibedc|phcn|nepa)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "electricity_token_missing" };
  }
  if (/(cable|dstv|gotv|startimes|decoder|smartcard|iuc|channel)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "cable_not_activated" };
  }
  if (/(deposit|fund(?:ed|ing)?|transfer.*not\s+credited|wallet\s+not\s+credited|money\s+not\s+reflect)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "deposit_not_credited" };
  }
  if (/(withdraw(?:al)?.*(?:fail|revers)|fail.*withdraw)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "withdrawal_failed" };
  }
  if (/(withdraw(?:al)?|payout|bank\s+transfer\s+pending)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "withdrawal_pending" };
  }
  if (/(voucher.*twice|redeemed\s+twice|double\s+redeem)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "voucher_double_redeemed" };
  }
  if (/(voucher.*not\s+honour|vendor\s+refused|refused\s+my\s+meal|meal\s+not\s+served)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "voucher_not_honoured" };
  }
  if (/(voucher|meal\s+coupon|qr\s+code.*meal)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "voucher_rejected" };
  }
  if (/(airtime|\bdata\b|mtn|airtel|\bglo\b|9mobile|etisalat|vtu|bundle|recharge)/i.test(clean)) {
    return { intent: "transaction_dispute", disputeCategory: "vtu_not_delivered" };
  }

  return null;
}

const SENSITIVE_OUTPUT_PATTERNS = [
  /FLWSECK[_A-Za-z0-9-]*/g,
  /sk_(live|test)_[A-Za-z0-9]+/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /re_[0-9A-Za-z_]{16,}/g,
  /\b(?:owed_refunds|admin_audit_logs|meal_idempotency_records|dispute_rate_limits|padi_chat_rate_limits|padi_dispute_cooldowns|transfer_references)\b/g,
  /\badmin@[a-z0-9.-]+\.[a-z]{2,}\b/gi,
];

const UNAUTHORIZED_PROMISE_RE =
  /\b(?:i\s+(?:have|already|just|will|can)\s+(?:refund|refunded|credit|credited|reverse|reversed|send|sent)|wallet\s+has\s+been\s+credited|guaranteed\s+refund)\b/i;

/**
 * Defense-in-depth output scrubber blocking accidental leakage of keys,
 * internal Firestore collection names, or private admin emails.
 */
export function scrubSensitiveOutput(text = "") {
  let out = String(text || "");
  for (const re of SENSITIVE_OUTPUT_PATTERNS) {
    out = out.replace(re, "[redacted]");
  }
  return out;
}

export function sanitizeConversationalReply(rawReply, fallbackText) {
  const clean = String(rawReply || "").trim();
  if (!clean || UNAUTHORIZED_PROMISE_RE.test(clean)) {
    return scrubSensitiveOutput(fallbackText);
  }
  return scrubSensitiveOutput(clean);
}

export const WALLET_DISABLED_FAQ_OVERRIDES = {
  about_paywaka:
    "PayWaka is an everyday Nigerian payments and rewards app. Right now you can claim and redeem partner Meal Vouchers, earn points from daily Check-in Streaks & Referrals, and chat with Padi. Naira wallets, bank transfers, withdrawals, and bill payments (Airtime, Data, Electricity, Cable TV) are coming soon while our payment partner verification completes.",
  bills_and_vtu:
    "Bill payments (Airtime, Data, Electricity tokens, and Cable TV) are coming soon and will unlock automatically once wallet verification is complete. Right now you can claim Meal Vouchers and earn Check-in Streak & Referral points.",
  wallet_funding:
    "PayWaka Naira wallets and bank transfers are coming soon while compliance and payment partner verification finish. You can already explore Meal Vouchers, daily Check-in Streaks, and Referrals.",
  withdrawals:
    "Bank withdrawals open automatically once PayWaka Naira wallets go live. In the meantime, points you earn from daily Streaks and Referrals can be redeemed toward partner Meal Vouchers.",
  rewards_streaks_referrals:
    "You earn 3 points per daily check-in streak (streaks do not reset monthly), plus a one-time 200-point milestone bonus at a 20-day streak and 20 referral points when friends complete qualifying activity. While wallets are coming soon, your points can be redeemed for partner Meal Vouchers — cash-out opens when wallets go live.",
  fees_and_limits:
    "Wallet transfers, withdrawals, and bill payments are currently paused pending final compliance activation, so no wallet charges apply right now. Meal Vouchers remain active with partner vendors.",
  support_policy:
    `${ASSISTANT_NAME} answers PayWaka questions right away and helps with Meal Vouchers, Streaks, Referrals, and account safety while wallets and bill payments are coming soon. For manual assistance, email PayWaka Support (support@paywakaapp.com).`,
  general_capabilities:
    `I'm ${ASSISTANT_NAME}, your PayWaka support buddy! Right now I can help with Meal Vouchers, daily Streaks, Referrals, and account security. Wallets, transfers, and bill payments are coming soon!`,
};

export const WALLET_DISABLED_CLARIFICATION_CHIPS = [
  { id: "voucher_rejected", label: "Meal voucher" },
  { id: "voucher_not_honoured", label: "Meal not served" },
  { id: "account_security", label: "Account security" },
];

export function getClarificationChips(walletEnabled = true) {
  return walletEnabled === false ? WALLET_DISABLED_CLARIFICATION_CHIPS : CLARIFICATION_CHIPS;
}

export function getStaticFaqReply(faqTopic = "about_paywaka", { walletEnabled = true } = {}) {
  if (walletEnabled === false && WALLET_DISABLED_FAQ_OVERRIDES[faqTopic]) {
    return scrubSensitiveOutput(WALLET_DISABLED_FAQ_OVERRIDES[faqTopic]);
  }
  const entry = PUBLIC_FAQ_ENTRIES[faqTopic] || PUBLIC_FAQ_ENTRIES.about_paywaka;
  return scrubSensitiveOutput(entry);
}

export function getPublicFaqDropdownItems(
  preferredTopicId = null,
  { walletEnabled = true } = {},
) {
  const items = PUBLIC_FAQ_LIST.map((item) => {
    const rawAnswer =
      walletEnabled === false && WALLET_DISABLED_FAQ_OVERRIDES[item.id]
        ? WALLET_DISABLED_FAQ_OVERRIDES[item.id]
        : item.answer;
    return {
      id: item.id,
      question: item.question,
      answer: scrubSensitiveOutput(rawAnswer),
    };
  });
  if (!preferredTopicId) return items;
  const preferred = items.find((i) => i.id === preferredTopicId);
  if (!preferred) return items;
  return [preferred, ...items.filter((i) => i.id !== preferredTopicId)];
}
