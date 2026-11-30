/**
 * Padi Server-Side Templated Replies
 * All user-facing messages are rendered deterministically from verified state.
 * The LLM never writes user-facing replies or promises refunds/timelines.
 */
import { ASSISTANT_NAME } from "./config.js";

const TEMPLATE_BUILDERS = {
  delivered: ({ providerRef = "N/A", serviceLabel = "purchase" }) =>
    `${ASSISTANT_NAME} verified with our provider that your ${serviceLabel} was delivered (Provider Ref: ${providerRef}). Please dial *310# / *323# (or check your SMS/bundle balance) to confirm.`,

  processing: ({ etaText = "within 30 minutes", reference = "" }) =>
    `Your transaction${reference ? ` (${reference})` : ""} is currently processing with the provider. Please allow ${etaText} — ${ASSISTANT_NAME} will automatically re-check and update you.`,

  refunded: ({ amountText = "your payment", reference = "" }) =>
    `Confirmed: the provider did not complete this transaction${reference ? ` (${reference})` : ""}. ${ASSISTANT_NAME} has refunded ${amountText} back to your PayWaka wallet.`,

  token_resent: ({ token = "", meterNo = "", units = "" }) =>
    `${ASSISTANT_NAME} confirmed your electricity payment succeeded. Your meter token${meterNo ? ` for ${meterNo}` : ""} is ${token}${units ? ` (${units})` : ""}. We also sent a copy to your email and notifications.`,

  cable_activated: ({ providerRef = "N/A", smartCardNo = "" }) =>
    `${ASSISTANT_NAME} confirmed your Cable TV subscription is active (Provider Ref: ${providerRef}). If channels have not updated${smartCardNo ? ` on ${smartCardNo}` : ""}, please leave your decoder powered on for 10–15 minutes or reboot it.`,

  already_credited: ({ amountText = "your deposit", reference = "" }) =>
    `${ASSISTANT_NAME} verified your payment and confirmed ${amountText} has already been credited to your PayWaka wallet ledger${reference ? ` (Ref: ${reference})` : ""}.`,

  not_received_by_us: ({ reference = "" }) =>
    `${ASSISTANT_NAME} checked with Flutterwave and has not received a completed settlement for this payment${reference ? ` (${reference})` : ""}. If your bank debited you, banks usually auto-reverse unsettled transfers within 24 hours. Keep your bank session ID handy if you need to check with your bank.`,

  no_duplicate_found: ({ amountText = "your payment", reference = "" }) =>
    `${ASSISTANT_NAME} checked your PayWaka ledger and found only a single debit of ${amountText}${reference ? ` (Ref: ${reference})` : ""} in that time window — no duplicate charge occurred.`,

  no_matching_transaction: () =>
    `${ASSISTANT_NAME} could not find a matching transaction or voucher on your account for that claim. Please select the exact transaction from your history or paste a valid payment reference so I can verify it.`,

  category_txn_mismatch: ({ categoryLabel = "this issue", txnCategory = "transaction" }) =>
    `That ${txnCategory} transaction does not match "${categoryLabel}". Please pick the matching transaction or choose the right issue type so ${ASSISTANT_NAME} can check it properly.`,

  needs_clarification: () =>
    `I want to make sure I check the right thing for you. Pick one of the options below or tell me which PayWaka service you need help with:`,

  needs_deposit_reference: () =>
    `To verify a missing deposit with our payment processor, please paste your transaction reference (tx_ref) or bank transfer reference below.`,

  deposit_ref_unverifiable: ({ reference = "" }) =>
    `${ASSISTANT_NAME} could not verify a settled deposit for reference${reference ? ` "${reference}"` : ""} right now. Please double-check the reference from your bank receipt and try again.`,

  voucher_not_found: () =>
    `${ASSISTANT_NAME} could not find an active meal voucher on your account matching that claim. Please open the voucher directly from My Meal Vouchers to report an issue.`,

  voucher_expired: ({ voucherCode = "" }) =>
    `Your meal voucher${voucherCode ? ` (${voucherCode})` : ""} has already expired and can no longer be redeemed.`,

  voucher_not_double_redeemed: ({ voucherCode = "" }) =>
    `${ASSISTANT_NAME} checked our redemption ledger for voucher${voucherCode ? ` (${voucherCode})` : ""} and confirmed it was NOT redeemed more than once.`,

  dispute_cooldown: () =>
    `You have submitted multiple unverified claims recently. Please wait 24 hours or open a report directly from a verified transaction receipt in your history.`,

  security_confirm_prompt: () =>
    `If someone else accessed your PayWaka account or you suspect unauthorized activity, tap the button below to immediately lock outgoing transfers/purchases and alert our security team.`,

  chat_deflection: () =>
    `I'm ${ASSISTANT_NAME}, your PayWaka assistant! I can answer questions about PayWaka features or verify your transactions, bills, deposits, withdrawals, and meal vouchers. How can I help you today?`,

  feedback_ack: () =>
    `Thanks for sharing that! ${ASSISTANT_NAME} has logged your feedback for the PayWaka product team.`,

  sent_to_bank: ({ amountText = "your withdrawal", reference = "", sessionId = "" }) =>
    `${ASSISTANT_NAME} verified with Flutterwave that ${amountText} was sent to your bank account (Ref: ${reference}${sessionId ? ` · Session ID: ${sessionId}` : ""}). Please share this reference with your bank if it has not reflected yet.`,

  reversed: ({ amountText = "your withdrawal", reference = "" }) =>
    `${ASSISTANT_NAME} confirmed this withdrawal failed${reference ? ` (${reference})` : ""} and ${amountText} has been reversed back into your PayWaka wallet.`,

  wrong_recipient_policy: () =>
    `Transactions completed on a third-party network or meter number cannot be automatically reversed once delivered by the operator. If you believe there was a processing error, you can request a manual review.`,

  voucher_still_valid: ({ voucherCode = "", expiresText = "" }) =>
    `Your meal voucher${voucherCode ? ` (${voucherCode})` : ""} is still valid and unused${expiresText ? ` (expires ${expiresText})` : ""}. Present the QR code at the merchant counter and enter your 4-digit PIN to redeem.`,

  voucher_restored: ({ voucherCode = "" }) =>
    `${ASSISTANT_NAME} verified no completed redemption was recorded for your voucher${voucherCode ? ` (${voucherCode})` : ""} and restored it to Active so you can use it again.`,

  voucher_honour_escalated: ({ vendorName = "the merchant" }) =>
    `${ASSISTANT_NAME} has logged your report regarding ${vendorName} and escalated it as priority for human review with your full redemption details. An agent will follow up within 24 hours.`,

  security_locked: () =>
    `For your protection, ${ASSISTANT_NAME} has temporarily locked outgoing transfers and purchases on your account and alerted our security team immediately. A human specialist will review your account shortly.`,

  escalated_ack: () =>
    `${ASSISTANT_NAME} has gathered your transaction evidence and escalated this case for human review. A PayWaka specialist will review and update you within 24 hours.`,

  escalated_merchant: ({ vendorName = "the merchant" }) =>
    `${ASSISTANT_NAME} has attached your voucher and ${vendorName} details and escalated this to our merchant support team. You will receive an update within 24 hours.`,

  admin_resolved: ({ note = "" }) =>
    note
      ? `Resolved by PayWaka Support: ${note}`
      : `Your dispute has been reviewed and resolved by PayWaka Support.`,

  admin_rejected: ({ note = "" }) =>
    note
      ? `Update from PayWaka Support: ${note}`
      : `Your dispute was reviewed and could not be approved based on verified provider records.`,
};

export function renderPadiTemplate(templateId, vars = {}) {
  const fn = TEMPLATE_BUILDERS[templateId] || TEMPLATE_BUILDERS.escalated_ack;
  return fn(vars || {});
}

export const TEMPLATE_IDS = Object.keys(TEMPLATE_BUILDERS);
