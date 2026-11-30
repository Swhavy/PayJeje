import React, { useCallback, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  PULL_MAX_DISTANCE,
  PULL_REFRESH_THRESHOLD,
  computePullDistance,
  isSwipeGestureVertical,
  shouldTriggerRefresh,
} from "@/lib/pullToRefresh";

/**
 * Checks whether an element sits inside an overlay/dialog or a scrollable
 * inner container that has not reached the top (`scrollTop > 0`).
 */
function shouldIgnoreTouchStart(target) {
  if (!target || typeof target.closest !== "function") return false;
  if (
    target.closest(
      '[role="dialog"], [data-radix-popper-content-wrapper], [data-no-pull-refresh], input, textarea, select',
    )
  ) {
    return true;
  }

  let el = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollHeight > el.clientHeight + 2) {
      const style = window.getComputedStyle(el);
      const overflowY = style?.overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && el.scrollTop > 2) {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Mobile-friendly Pull-to-Refresh wrapper around the dashboard main content.
 * Engages smoothly when dragging downward from scroll top (`window.scrollY <= 0`).
 */
export default function PullToRefresh({
  onRefresh,
  children,
  className = "",
  threshold = PULL_REFRESH_THRESHOLD,
}) {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const trackingRef = useRef({
    active: false,
    lockedDirection: null, // "vertical" | "horizontal" | null
    startX: 0,
    startY: 0,
    crossedThreshold: false,
  });

  const handleTouchStart = useCallback(
    (e) => {
      if (isRefreshing || typeof onRefresh !== "function") return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 2) return;
      if (shouldIgnoreTouchStart(e.target)) return;

      const touch = e.touches[0];
      trackingRef.current = {
        active: true,
        lockedDirection: null,
        startX: touch.clientX,
        startY: touch.clientY,
        crossedThreshold: false,
      };
      setIsDragging(true);
    },
    [isRefreshing, onRefresh],
  );

  const handleTouchMove = useCallback(
    (e) => {
      const st = trackingRef.current;
      if (!st.active || isRefreshing || e.touches.length !== 1) return;

      const touch = e.touches[0];
      const deltaX = touch.clientX - st.startX;
      const deltaY = touch.clientY - st.startY;

      if (!st.lockedDirection) {
        if (Math.abs(deltaX) > 10 && Math.abs(deltaX) >= Math.abs(deltaY)) {
          st.lockedDirection = "horizontal";
          st.active = false;
          setIsDragging(false);
          setPullDistance(0);
          return;
        }
        if (isSwipeGestureVertical(deltaX, deltaY)) {
          if (window.scrollY > 2) {
            st.active = false;
            setIsDragging(false);
            setPullDistance(0);
            return;
          }
          st.lockedDirection = "vertical";
        } else {
          return;
        }
      }

      if (deltaY <= 0) {
        setPullDistance(0);
        return;
      }

      const nextDist = computePullDistance(deltaY, PULL_MAX_DISTANCE);
      setPullDistance(nextDist);

      const reached = shouldTriggerRefresh(nextDist, threshold);
      if (reached && !st.crossedThreshold) {
        st.crossedThreshold = true;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(10);
        }
      } else if (!reached) {
        st.crossedThreshold = false;
      }
    },
    [isRefreshing, threshold],
  );

  const finishPull = useCallback(async () => {
    const st = trackingRef.current;
    if (!st.active) return;
    st.active = false;
    st.lockedDirection = null;
    st.crossedThreshold = false;
    setIsDragging(false);

    const currentDist = pullDistance;
    if (shouldTriggerRefresh(currentDist, threshold) && typeof onRefresh === "function") {
      setIsRefreshing(true);
      setPullDistance(56);
      try {
        await onRefresh();
      } finally {
        setIsRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  }, [onRefresh, pullDistance, threshold]);

  const progress = Math.min(1, pullDistance / threshold);
  const isReady = shouldTriggerRefresh(pullDistance, threshold);
  const showIndicator = isRefreshing || pullDistance > 8;

  return (
    <div
      className={cn("relative overscroll-y-contain", className)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishPull}
      onTouchCancel={finishPull}
    >
      {/* Floating Obsidian Ember Emerald Pull Indicator */}
      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed left-1/2 top-16 z-30 -translate-x-1/2 transition-all duration-200 lg:hidden",
          showIndicator ? "opacity-100" : "opacity-0 -translate-y-4",
        )}
        style={{
          transform: `translate(-50%, ${Math.max(4, Math.min(54, pullDistance * 0.65))}px)`,
        }}
      >
        <div
          className={cn(
            "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-lg backdrop-blur-xl",
            isReady || isRefreshing
              ? "border-brand-400/50 bg-card/95 text-brand-400 shadow-emerald-glow"
              : "border-border bg-card/90 text-muted-foreground",
          )}
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5 shrink-0", isRefreshing && "animate-spin text-brand-400")}
            style={
              isRefreshing
                ? undefined
                : { transform: `rotate(${Math.round(progress * 270)}deg)` }
            }
          />
          <span>
            {isRefreshing
              ? "Refreshing account..."
              : isReady
                ? "Release to refresh"
                : "Pull to refresh"}
          </span>
        </div>
      </div>

      {/* Subtle rubber-band content offset */}
      <div
        style={{
          transform: pullDistance > 0 ? `translate3d(0, ${Math.round(pullDistance * 0.35)}px, 0)` : undefined,
          transition: isDragging ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {children}
      </div>
    </div>
  );
}
