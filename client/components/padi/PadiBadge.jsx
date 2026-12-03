import React from "react";
import PadiAvatarIcon from "@/assets/padi/padi-avatar.svg?react";
import { ASSISTANT_NAME } from "@/lib/padiConfig";
import { cn } from "@/lib/utils";

/**
 * On-brand Padi Support Identity Emblem (3A Obsidian Emerald & Pearl).
 */
export default function PadiBadge({
  subtitle = "PayWaka Support",
  compact = false,
  className = "",
}) {
  return (
    <div className={cn("flex items-center gap-2.5 min-w-0 max-w-full", className)}>
      <PadiAvatarIcon
        aria-hidden="true"
        className={cn(
          "shrink-0 rounded-full shadow-[0_6px_18px_-8px_hsl(var(--brand-400)/0.45)]",
          compact ? "h-8 w-8" : "h-10 w-10",
        )}
      />
      <div className="min-w-0 text-left">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "font-extrabold tracking-tight text-foreground",
              compact ? "text-sm" : "text-base",
            )}
          >
            {ASSISTANT_NAME}
          </span>
          <span className="pw-chip-brand text-[10px] px-2 py-0.5 leading-none">
            AI Triage
          </span>
        </div>
        {subtitle && (
          <p className="text-[11px] text-muted-foreground leading-snug mt-0.5 break-words">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
