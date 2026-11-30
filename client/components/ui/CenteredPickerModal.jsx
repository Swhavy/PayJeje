import React, { useMemo, useState, useEffect } from "react";
import ModalPortal from "@/components/ui/ModalPortal";
import { Input } from "@/components/ui/input";
import { Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Centered searchable picker dialog built on ModalPortal.
 * Prevents long dropdown lists (DISCOs, Cable TV packages, Data plans) from clipping
 * against top or bottom viewport extremes on mobile and desktop screens.
 */
export default function CenteredPickerModal({
  isOpen,
  onClose,
  title,
  subtitle = "",
  options = [],
  value = "",
  onSelect,
  searchPlaceholder = "Search options...",
  emptyMessage = "No matching options found.",
  showSearchThreshold = 6,
}) {
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery("");
    }
  }, [isOpen]);

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label || ""} ${opt.sublabel || ""} ${opt.priceText || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, searchQuery]);

  const showSearch = options.length >= showSearchThreshold;

  return (
    <ModalPortal
      isOpen={Boolean(isOpen)}
      onClose={onClose}
      variant="dialog"
      noPadding
      maxWidthClass="max-w-md"
      cardClassName="flex flex-col max-h-[78dvh] overflow-hidden"
      ariaLabel={title || "Select option"}
    >
      {/* Sticky Header */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-foreground truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-caption text-muted-foreground truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close picker"
          className="pw-tap pw-pressable inline-flex items-center justify-center rounded-panel text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Instant Search Bar for Long Lists */}
      {showSearch && (
        <div className="px-4 sm:px-5 py-2.5 border-b border-border/70 shrink-0 bg-muted/20">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={searchPlaceholder}
              autoFocus
              className="pl-9 h-10 text-xs sm:text-sm"
            />
          </div>
        </div>
      )}

      {/* Scrollable Options */}
      <div className="p-2.5 sm:p-3 overflow-y-auto flex-1 space-y-1">
        {filteredOptions.length === 0 ? (
          <div className="py-10 px-4 text-center">
            <p className="text-xs sm:text-sm text-muted-foreground">{emptyMessage}</p>
          </div>
        ) : (
          filteredOptions.map((opt) => {
            const isSelected = String(opt.value) === String(value);
            return (
              <button
                key={opt.key || opt.value}
                type="button"
                onClick={() => {
                  onSelect?.(opt.value, opt);
                  onClose?.();
                }}
                className={cn(
                  "pw-pressable w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-panel text-left transition-all border",
                  isSelected
                    ? "bg-brand-tint border-brand-400/50 text-foreground shadow-sm"
                    : "border-transparent hover:bg-muted/70 text-foreground",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-semibold leading-snug break-words">
                    {opt.label}
                  </p>
                  {opt.sublabel && (
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      {opt.sublabel}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {opt.priceText && (
                    <span className="pw-num text-xs font-bold text-brand-400 whitespace-nowrap">
                      {opt.priceText}
                    </span>
                  )}
                  <span
                    className={cn(
                      "h-5 w-5 rounded-pill inline-flex items-center justify-center border transition-colors",
                      isSelected
                        ? "bg-brand-500 border-brand-500 text-brand-foreground"
                        : "border-border/70 bg-transparent text-transparent",
                    )}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </ModalPortal>
  );
}
