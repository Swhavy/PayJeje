/**
 * Padi — Client-Side Configuration (Launch Services Only).
 * Strictly excludes gift cards, surveys, tasks, and internet subscriptions.
 */

export const ASSISTANT_NAME = "Padi";
export const PADI_WELCOME_GREETING =
  "How far! I'm Padi, your padi. Wetin happen?";

export const PADI_FAQ_ITEMS = [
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
      "PayWaka supports Airtime, Data bundles, Electricity tokens, and Cable TV (DStv, GOtv, Startimes). Every receipt and electricity token is saved in your Bill History and Receipts.",
  },
  {
    id: "wallet_funding",
    question: "How do I fund my PayWaka wallet?",
    answer:
      "Fund your PayWaka wallet via bank transfer or card on the Wallet page. Most transfers reflect within minutes. If a transfer has not reflected after 15 minutes, keep your payment reference (tx_ref) or bank session ID handy and share it with Padi in Chat.",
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
      "Claim a partner meal offer, present your QR code at the vendor counter, and enter your 4-digit PIN to redeem. Check voucher status and expiry dates anytime under My Meal Vouchers.",
  },
  {
    id: "fees_and_limits",
    question: "What are PayWaka's fees and auto-refund rules?",
    answer:
      "Service charges are shown clearly before you confirm payment. Confirmed failed bills or withdrawals up to ₦20,000 are automatically refunded or reversed after verification, while verified issues above ₦20,000 go to human support.",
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
      "Padi answers PayWaka questions right away and checks transaction issues directly against verified backend and provider records before taking action. Verified escalations go to PayWaka Support (support@paywakaapp.com).",
  },
];

export const PADI_DISPUTE_CHIPS_BY_SERVICE = {
  airtime: [
    { id: "vtu_not_delivered", label: "Airtime not received" },
    { id: "double_charge", label: "Charged twice" },
    { id: "wrong_recipient", label: "Wrong phone number" },
    { id: "other", label: "Other issue" },
  ],
  data: [
    { id: "vtu_not_delivered", label: "Data not received" },
    { id: "double_charge", label: "Charged twice" },
    { id: "wrong_recipient", label: "Wrong phone number" },
    { id: "other", label: "Other issue" },
  ],
  electricity: [
    { id: "electricity_token_missing", label: "Token missing" },
    { id: "double_charge", label: "Charged twice" },
    { id: "wrong_recipient", label: "Wrong meter number" },
    { id: "other", label: "Other issue" },
  ],
  cable: [
    { id: "cable_not_activated", label: "Channels not activated" },
    { id: "double_charge", label: "Charged twice" },
    { id: "wrong_recipient", label: "Wrong smartcard / IUC" },
    { id: "other", label: "Other issue" },
  ],
  deposit: [
    { id: "deposit_not_credited", label: "Deposit not credited" },
    { id: "other", label: "Other issue" },
  ],
  withdrawal: [
    { id: "withdrawal_pending", label: "Withdrawal still pending" },
    { id: "withdrawal_failed", label: "Failed without reversal" },
    { id: "double_charge", label: "Charged twice" },
    { id: "other", label: "Other issue" },
  ],
  voucher: [
    { id: "voucher_not_honoured", label: "Meal not served by vendor" },
    { id: "voucher_rejected", label: "Vendor could not redeem" },
    { id: "voucher_double_redeemed", label: "Voucher redeemed twice" },
    { id: "other", label: "Other issue" },
  ],
  other: [
    { id: "account_security", label: "Unauthorized activity" },
    { id: "other", label: "Other issue" },
  ],
};

export const PADI_FEEDBACK_NEGATIVE_CHIPS = [
  "Too slow",
  "Too expensive",
  "Confusing",
  "Something else",
];

export const FEEDBACK_PROMPT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export const PADI_HIDDEN_LAUNCHER_PREFIXES = [
  "/paymentconfirmation",
  "/paymentsuccesful",
  "/animate",
  "/withdrawstate",
  "/auth",
  "/merchant/login",
  "/merchant/terminal",
];

export function shouldShowPadiLauncher(pathname = "") {
  const clean = String(pathname || "")
    .trim()
    .toLowerCase();
  if (!clean) return true;
  return !PADI_HIDDEN_LAUNCHER_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
  );
}

/**
 * Show Padi's 28px avatar only on the first message of each consecutive Padi group.
 */
export function shouldShowAvatarForMessage(messages = [], index = 0) {
  if (!Array.isArray(messages) || index < 0 || index >= messages.length) {
    return false;
  }
  const msg = messages[index];
  if (!msg || msg.sender !== "padi") return false;
  if (index === 0) return true;
  return messages[index - 1]?.sender !== "padi";
}

export function normalizePadiServiceType(tx = {}) {
  if (tx?.serviceType && PADI_DISPUTE_CHIPS_BY_SERVICE[tx.serviceType]) {
    return tx.serviceType;
  }
  const raw =
    `${tx?.category || ""} ${tx?.transactionType || ""} ${tx?.type || ""} ${tx?.title || ""}`.toLowerCase();
  if (raw.includes("voucher") || raw.includes("meal")) return "voucher";
  if (raw.includes("airtime")) return "airtime";
  if (raw.includes("data")) return "data";
  if (raw.includes("elec")) return "electricity";
  if (
    raw.includes("cable") ||
    raw.includes("dstv") ||
    raw.includes("gotv") ||
    raw.includes("startimes")
  ) {
    return "cable";
  }
  if (
    raw.includes("withdraw") ||
    raw.includes("p2p") ||
    raw.includes("transfer to")
  ) {
    return "withdrawal";
  }
  if (
    raw.includes("deposit") ||
    raw.includes("funding") ||
    raw.includes("inflow")
  ) {
    return "deposit";
  }
  return "other";
}

export function getPadiChipsForTransaction(tx = {}) {
  const svc = normalizePadiServiceType(tx);
  return (
    PADI_DISPUTE_CHIPS_BY_SERVICE[svc] || PADI_DISPUTE_CHIPS_BY_SERVICE.other
  );
}

/**
 * Enforces the 7-day automatic feedback prompt cooldown and open-dispute guard.
 */
export function canShowAutoFeedbackPrompt({
  lastFeedbackPromptAt = null,
  hasOpenDispute = false,
  nowMs = Date.now(),
} = {}) {
  if (hasOpenDispute) return false;
  if (!lastFeedbackPromptAt) return true;
  let lastMs = 0;
  if (typeof lastFeedbackPromptAt?.toMillis === "function") {
    lastMs = lastFeedbackPromptAt.toMillis();
  } else if (typeof lastFeedbackPromptAt?.seconds === "number") {
    lastMs = lastFeedbackPromptAt.seconds * 1000;
  } else {
    const parsed = Date.parse(String(lastFeedbackPromptAt));
    lastMs = Number.isFinite(parsed) ? parsed : 0;
  }
  if (!lastMs) return true;
  return nowMs - lastMs >= FEEDBACK_PROMPT_COOLDOWN_MS;
}
