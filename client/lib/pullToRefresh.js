/**
 * Pure pull-to-refresh physics and gesture helpers for mobile touch screens.
 */

export const PULL_REFRESH_THRESHOLD = 72;
export const PULL_MAX_DISTANCE = 128;

/**
 * Computes damped rubber-band pull distance from raw vertical finger delta.
 * Returns 0 for non-positive deltas and asymptotically approaches `maxDistance`.
 */
export function computePullDistance(rawDelta, maxDistance = PULL_MAX_DISTANCE) {
  const dy = Number(rawDelta);
  const max = Number(maxDistance);
  if (!Number.isFinite(dy) || dy <= 0 || !Number.isFinite(max) || max <= 0) {
    return 0;
  }
  const damped = (dy * max) / (dy + max);
  return Math.min(max, Math.round(damped * 10) / 10);
}

/**
 * Determines whether releasing at `pullDistance` should trigger a refresh.
 */
export function shouldTriggerRefresh(pullDistance, threshold = PULL_REFRESH_THRESHOLD) {
  const dist = Number(pullDistance);
  const min = Number(threshold);
  return Number.isFinite(dist) && Number.isFinite(min) && dist >= min;
}

/**
 * Returns true only when downward swipe clearly dominates horizontal pan,
 * avoiding interference with horizontal carousels or left/right swipes.
 */
export function isSwipeGestureVertical(deltaX, deltaY) {
  const dx = Math.abs(Number(deltaX) || 0);
  const dy = Number(deltaY) || 0;
  return dy > 6 && dy > dx * 1.2;
}
