import React, { useId } from "react";
import { cn } from "@/lib/utils";

const SIZE_SCALE = {
  sm: "scale-[0.62]",
  md: "scale-[0.82] sm:scale-[0.9]",
  lg: "scale-100",
};

/**
 * Branded PayWaka orbital emblem loader matching PayWaka's obsidian glass & emerald palette.
 * - variant="overlay": Full-viewport translucent dark backdrop (`bg-[#060A08]/75 backdrop-blur-md`).
 * - variant="inline": Compact centered block for card/page loading states.
 */
export default function PaywakaLoader({
  variant = "overlay",
  size = "md",
  label = "",
  sublabel = "",
  className = "",
}) {
  const gradId = useId().replace(/:/g, "");

  const stage = (
    <div className={cn("flex flex-col items-center justify-center gap-3", className)}>
      <div
        className={cn("pw-loader-stage", SIZE_SCALE[size] || SIZE_SCALE.md)}
        role="status"
        aria-live="polite"
        aria-label={label || "Loading"}
      >
        <div className="pw-loader-ambient-glow" />
        <div className="pw-loader-ripple-ring" />

        <svg className="pw-loader-orbit-svg" viewBox="0 0 148 148" aria-hidden="true">
          <circle className="pw-loader-orbit-track" cx="74" cy="74" r="64" />
        </svg>

        <svg
          className="pw-loader-orbit-svg pw-loader-orbit-primary"
          viewBox="0 0 148 148"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`emeraldSweep-${gradId}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0" />
              <stop offset="55%" stopColor="#10B981" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#6EE7B7" stopOpacity="1" />
            </linearGradient>
          </defs>
          <circle
            className="pw-loader-orbit-arc-primary"
            cx="74"
            cy="74"
            r="64"
            stroke={`url(#emeraldSweep-${gradId})`}
          />
        </svg>

        <svg
          className="pw-loader-orbit-svg pw-loader-orbit-secondary"
          viewBox="0 0 148 148"
          aria-hidden="true"
        >
          <circle className="pw-loader-orbit-arc-secondary" cx="74" cy="74" r="56" />
        </svg>

        <div className="pw-loader-emblem-disc">
          <img
            className="pw-loader-logo-mark"
            src="/logo.png"
            alt="PayWaka"
            draggable={false}
          />
        </div>
      </div>

      {label && (
        <p className="text-xs sm:text-sm font-semibold tracking-wide text-emerald-100/90 text-center">
          {label}
        </p>
      )}
      {sublabel && (
        <p className="text-[11px] text-emerald-200/60 text-center max-w-xs">{sublabel}</p>
      )}
    </div>
  );

  if (variant === "inline") {
    return stage;
  }

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#060A08]/75 backdrop-blur-md p-4">
      {stage}
    </div>
  );
}
