import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Loader2, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReceiptStrip, ReceiptWordmark } from "@/components/receipts/ReceiptParts";
import { cn } from "@/lib/utils";

const NetworkStatusContext = createContext({
  isOnline: true,
  isChecking: false,
  justReconnected: false,
  lastCheckedAt: null,
  checkConnectivity: async () => true,
  reportNetworkError: async () => true,
});

export function useNetworkStatus() {
  return useContext(NetworkStatusContext);
}

/**
 * Branded PayWaka 3A Glassmorphic offline / network outage recovery UI.
 * Prevents any fallback to browser default error pages during network loss.
 */
export function NetworkOutageView({
  title = "No Internet Connection",
  description = "PayWaka couldn't reach our servers right now. Check your mobile data or Wi-Fi connection and try again.",
  onRetry,
  isRetrying = false,
  secondaryActionLabel,
  onSecondaryAction,
  fullScreen = false,
  className = "",
}) {
  return (
    <div
      className={cn(
        fullScreen
          ? "min-h-screen pw-app-canvas flex items-center justify-center p-4 pt-safe pb-safe"
          : "w-full flex items-center justify-center py-4",
        className,
      )}
    >
      <div className="pw-glass-hero w-full max-w-md overflow-hidden shadow-2xl">
        <ReceiptStrip />
        <div className="p-6 sm:p-7 space-y-5 text-center">
          <div className="flex justify-center">
            <ReceiptWordmark subtitle="CONNECTION INTERRUPTED" />
          </div>

          <div className="mx-auto h-14 w-14 pw-tile-ruby rounded-pill">
            <WifiOff className="h-6 w-6" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-section-title sm:text-lg text-foreground font-extrabold">
              {title}
            </h2>
            <p className="text-caption sm:text-sm text-muted-foreground leading-relaxed">
              {description}
            </p>
          </div>

          <div className="pw-panel p-3.5 text-left space-y-1.5">
            <span className="pw-label block">Quick Checks</span>
            <ul className="text-caption text-muted-foreground space-y-1 list-disc pl-4">
              <li>Make sure Airplane Mode is turned off.</li>
              <li>Switch between Wi-Fi and mobile data if signal is weak.</li>
              <li>PayWaka will sync automatically once connection returns.</li>
            </ul>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            {onRetry && (
              <Button
                type="button"
                onClick={onRetry}
                disabled={isRetrying}
                className="flex-1 h-11 rounded-pill font-bold"
              >
                {isRetrying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Checking Signal...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    <span>Retry Connection</span>
                  </>
                )}
              </Button>
            )}
            {secondaryActionLabel && onSecondaryAction && (
              <Button
                type="button"
                variant="outline"
                onClick={onSecondaryAction}
                className="flex-1 h-11 rounded-pill font-semibold"
              >
                {secondaryActionLabel}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function NetworkStatusProvider({ children }) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
      ? navigator.onLine
      : true,
  );
  const [isChecking, setIsChecking] = useState(false);
  const [justReconnected, setJustReconnected] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState(null);
  const wasOfflineRef = useRef(!isOnline);
  const reconnectTimerRef = useRef(null);

  const markOnline = useCallback(() => {
    setIsOnline(true);
    setLastCheckedAt(Date.now());
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setJustReconnected(true);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = setTimeout(() => {
        setJustReconnected(false);
      }, 2800);
    }
  }, []);

  const markOffline = useCallback(() => {
    wasOfflineRef.current = true;
    setIsOnline(false);
    setJustReconnected(false);
    setLastCheckedAt(Date.now());
  }, []);

  const checkConnectivity = useCallback(async () => {
    if (typeof window === "undefined") return true;
    setIsChecking(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const response = await fetch(`/manifest.webmanifest?pw_ping=${Date.now()}`, {
        method: "HEAD",
        cache: "no-store",
        signal: controller.signal,
      });
      if (response && response.ok) {
        markOnline();
        return true;
      }
      markOffline();
      return false;
    } catch {
      markOffline();
      return false;
    } finally {
      clearTimeout(timer);
      setIsChecking(false);
    }
  }, [markOffline, markOnline]);

  const reportNetworkError = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      markOffline();
      return false;
    }
    return await checkConnectivity();
  }, [checkConnectivity, markOffline]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleOnline = () => {
      checkConnectivity();
    };
    const handleOffline = () => {
      markOffline();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    };
  }, [checkConnectivity, markOffline]);

  return (
    <NetworkStatusContext.Provider
      value={{
        isOnline,
        isChecking,
        justReconnected,
        lastCheckedAt,
        checkConnectivity,
        reportNetworkError,
      }}
    >
      {(!isOnline || justReconnected) && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-0 inset-x-0 z-[120] pt-safe pointer-events-none flex justify-center px-3 pt-2"
        >
          {!isOnline ? (
            <div className="pointer-events-auto pw-card border-destructive/40 px-3.5 py-2 rounded-pill shadow-lg flex items-center gap-2.5 max-w-md">
              <span className="h-2.5 w-2.5 rounded-full bg-destructive animate-pulse shrink-0" />
              <WifiOff className="h-3.5 w-3.5 text-destructive shrink-0" />
              <span className="text-xs font-semibold text-foreground truncate">
                You&apos;re offline • Viewing cached PayWaka data
              </span>
              <button
                type="button"
                onClick={checkConnectivity}
                disabled={isChecking}
                className="pw-pressable ml-1 px-2.5 py-1 rounded-pill bg-destructive/15 text-destructive text-[11px] font-bold hover:bg-destructive/25 shrink-0 inline-flex items-center gap-1"
              >
                {isChecking ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>Retry</span>
              </button>
            </div>
          ) : (
            <div className="pointer-events-auto pw-card border-brand-400/40 bg-brand-tint/95 px-3.5 py-2 rounded-pill shadow-lg flex items-center gap-2">
              <Wifi className="h-3.5 w-3.5 text-brand-400 shrink-0" />
              <span className="text-xs font-bold text-brand-400">
                Back online • Connected to PayWaka
              </span>
            </div>
          )}
        </div>
      )}
      {children}
    </NetworkStatusContext.Provider>
  );
}

export default NetworkStatusProvider;
