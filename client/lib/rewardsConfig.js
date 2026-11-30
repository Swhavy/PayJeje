/**
 * Single source of truth for PayWaka promotional & referral point rewards.
 */
export const REFERRAL_REWARD_POINTS = 20;

export function formatReferralPointsLabel(count = 1) {
  const total = Math.max(0, Number(count || 0)) * REFERRAL_REWARD_POINTS;
  return `${total.toLocaleString("en-NG")} pts`;
}
