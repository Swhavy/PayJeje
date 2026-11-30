import { describe, expect, it } from "vitest";
import {
  PULL_MAX_DISTANCE,
  PULL_REFRESH_THRESHOLD,
  computePullDistance,
  isSwipeGestureVertical,
  shouldTriggerRefresh,
} from "../pullToRefresh";

describe("pullToRefresh mobile gesture helpers", () => {
  it("computes smooth damped pull distances bounded by PULL_MAX_DISTANCE", () => {
    expect(computePullDistance(0)).toBe(0);
    expect(computePullDistance(-40)).toBe(0);
    expect(computePullDistance(NaN)).toBe(0);

    const small = computePullDistance(40);
    const medium = computePullDistance(160);
    const large = computePullDistance(1200);

    expect(small).toBeGreaterThan(0);
    expect(medium).toBeGreaterThan(small);
    expect(large).toBeLessThanOrEqual(PULL_MAX_DISTANCE);
  });

  it("checks release threshold accurately", () => {
    expect(shouldTriggerRefresh(PULL_REFRESH_THRESHOLD - 1)).toBe(false);
    expect(shouldTriggerRefresh(PULL_REFRESH_THRESHOLD)).toBe(true);
    expect(shouldTriggerRefresh(PULL_REFRESH_THRESHOLD + 20)).toBe(true);
  });

  it("distinguishes downward vertical pulls from horizontal pans", () => {
    expect(isSwipeGestureVertical(2, 18)).toBe(true);
    expect(isSwipeGestureVertical(-4, 24)).toBe(true);
    expect(isSwipeGestureVertical(30, 12)).toBe(false);
    expect(isSwipeGestureVertical(0, -15)).toBe(false);
    expect(isSwipeGestureVertical(0, 4)).toBe(false);
  });
});
