/**
 * Padi — PayWaka Dispute Triage & Product Feedback Configuration
 * All thresholds, SLAs, model IDs, and rollout flags live here so they can be
 * tuned cleanly without altering the rules engine.
 */

export const ASSISTANT_NAME = "Padi";

export const TRIAGE_MODEL =
  process.env.PADI_TRIAGE_MODEL || "vertexai/gemini-2.5-flash-lite";

export const VERTEX_LOCATION =
  process.env.PADI_VERTEX_LOCATION || "us-central1";

export const ADMIN_REPORT_EMAIL =
  process.env.PADI_ADMIN_EMAIL || "support@paywakaapp.com";

export const ENFORCE_APP_CHECK =
  String(process.env.ENFORCE_APP_CHECK || "").trim().toLowerCase() === "true";

export const AUTO_REFUND_LIMIT = Number(
  process.env.PADI_AUTO_REFUND_LIMIT || 20000,
);

export const AUTO_CREDIT_MISSED_DEPOSITS =
  String(process.env.AUTO_CREDIT_MISSED_DEPOSITS || "").trim().toLowerCase() === "true";

export const SLA_MINUTES = {
  airtime: 30,
  data: 30,
  electricity: 120,
  cable: 60,
  withdrawal: 1440,
  deposit: 60,
  voucher: 60,
  default: 60,
};

export const MAX_DISPUTES_PER_DAY = 5;
export const MAX_CHAT_MESSAGES_PER_DAY = 20;
export const MAX_FEEDBACK_PER_DAY = 10;
export const REPEAT_DISPUTE_THRESHOLD_7D = 3;
export const UNVERIFIED_CLAIM_COOLDOWN_THRESHOLD_7D = 3;
export const UNVERIFIED_CLAIM_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const FEEDBACK_PROMPT_COOLDOWN_DAYS = 7;
export const CLASSIFIER_TIMEOUT_MS = 5000;
export const DOUBLE_CHARGE_WINDOW_MS = 10 * 60 * 1000;

/**
 * Returns authoritative Africa/Lagos calendar key (`YYYY-MM-DD`) and ISO week key (`YYYY-Www`).
 */
export function getLagosIsoWeekInfo(baseDate = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateKey = formatter.format(baseDate);
  const [y, m, d] = dateKey.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const isoYear = utcDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(((utcDate - yearStart) / 86400000 + 1) / 7);
  const weekKey = `${isoYear}-W${String(weekNo).padStart(2, "0")}`;
  return { dateKey, weekKey };
}

export function getPreviousLagosIsoWeekKey(baseDate = new Date()) {
  const sevenDaysAgo = new Date(baseDate.getTime() - 7 * 24 * 60 * 60 * 1000);
  return getLagosIsoWeekInfo(sevenDaysAgo).weekKey;
}
