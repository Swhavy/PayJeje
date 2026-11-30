import { SLA_MINUTES } from "./config.js";

/**
 * Padi Category Registry (Launch Services Only).
 * Strictly excludes gift cards, surveys, tasks, and internet subscriptions.
 * New services can be added later by appending an entry and verifier without
 * modifying the core triage engine.
 */
export const CATEGORIES = {
  vtu_not_delivered: {
    id: "vtu_not_delivered",
    label: "Airtime or Data not received",
    appliesTo: ["airtime", "data"],
    verifier: "clubkonnect",
    slaMinutes: SLA_MINUTES.data,
    enabled: true,
  },
  electricity_token_missing: {
    id: "electricity_token_missing",
    label: "Electricity token missing",
    appliesTo: ["electricity"],
    verifier: "clubkonnect",
    slaMinutes: SLA_MINUTES.electricity,
    enabled: true,
  },
  cable_not_activated: {
    id: "cable_not_activated",
    label: "Cable TV not activated",
    appliesTo: ["cable"],
    verifier: "clubkonnect",
    slaMinutes: SLA_MINUTES.cable,
    enabled: true,
  },
  double_charge: {
    id: "double_charge",
    label: "Charged twice",
    appliesTo: ["airtime", "data", "electricity", "cable", "withdrawal"],
    verifier: "ledger",
    slaMinutes: SLA_MINUTES.airtime,
    enabled: true,
  },
  wrong_recipient: {
    id: "wrong_recipient",
    label: "Sent to wrong number or meter",
    appliesTo: ["airtime", "data", "electricity", "cable"],
    verifier: "ledger",
    slaMinutes: SLA_MINUTES.airtime,
    enabled: true,
  },
  deposit_not_credited: {
    id: "deposit_not_credited",
    label: "Deposit not credited to wallet",
    appliesTo: ["deposit"],
    verifier: "flutterwave",
    slaMinutes: SLA_MINUTES.deposit,
    enabled: true,
  },
  withdrawal_pending: {
    id: "withdrawal_pending",
    label: "Withdrawal still pending",
    appliesTo: ["withdrawal"],
    verifier: "flutterwave",
    slaMinutes: SLA_MINUTES.withdrawal,
    enabled: true,
  },
  withdrawal_failed: {
    id: "withdrawal_failed",
    label: "Withdrawal failed without reversal",
    appliesTo: ["withdrawal"],
    verifier: "flutterwave",
    slaMinutes: SLA_MINUTES.withdrawal,
    enabled: true,
  },
  voucher_not_honoured: {
    id: "voucher_not_honoured",
    label: "Meal voucher not honoured by vendor",
    appliesTo: ["voucher"],
    verifier: "ledger",
    slaMinutes: SLA_MINUTES.voucher,
    enabled: true,
  },
  voucher_rejected: {
    id: "voucher_rejected",
    label: "Vendor could not redeem meal voucher",
    appliesTo: ["voucher"],
    verifier: "ledger",
    slaMinutes: SLA_MINUTES.voucher,
    enabled: true,
  },
  voucher_double_redeemed: {
    id: "voucher_double_redeemed",
    label: "Meal voucher redeemed more than once",
    appliesTo: ["voucher"],
    verifier: "ledger",
    slaMinutes: SLA_MINUTES.voucher,
    enabled: true,
  },
  account_security: {
    id: "account_security",
    label: "Unauthorized activity or account security",
    appliesTo: ["account", "any"],
    verifier: "none",
    slaMinutes: 15,
    enabled: true,
  },
  other: {
    id: "other",
    label: "Other issue",
    appliesTo: ["any"],
    verifier: "none",
    slaMinutes: SLA_MINUTES.withdrawal,
    enabled: true,
  },
  unclassified: {
    id: "unclassified",
    label: "General support review",
    appliesTo: ["any"],
    verifier: "none",
    slaMinutes: SLA_MINUTES.withdrawal,
    enabled: true,
  },
};

export const CATEGORY_IDS = Object.keys(CATEGORIES);

export function getCategoryConfig(categoryId) {
  return CATEGORIES[categoryId] || CATEGORIES.unclassified;
}
