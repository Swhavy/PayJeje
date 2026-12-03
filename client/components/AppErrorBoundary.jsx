import React, { useEffect } from "react";
import { AlertTriangle, Home, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ReceiptPerforation,
  ReceiptRow,
  ReceiptRows,
  ReceiptStatusPill,
  ReceiptStrip,
  ReceiptWordmark,
} from "@/components/receipts/ReceiptParts";

const CHUNK_RELOAD_KEY = "pw_chunk_reload_at";

function isChunkLoadError(error) {
  const msg = String(error?.message || error || "");
  const name = String(error?.name || "");
  return (
    name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /Unable to preload CSS/i.test(msg)
  );
}

function attemptSafeChunkReload() {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (!last || Date.now() - last > 15000) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return true;
    }
  } catch {
    // Ignore sessionStorage restrictions
  }
  return false;
}

class ErrorBoundaryCore extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      isChunkError: false,
      errorRef: "",
    };
  }

  static getDerivedStateFromError(error) {
    const chunkErr = isChunkLoadError(error);
    const refId = `PWK-ERR-${Math.abs(
      String(error?.message || "ERR")
        .split("")
        .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7),
    )
      .toString(36)
      .toUpperCase()
      .slice(0, 6)}`;

    return {
      hasError: true,
      isChunkError: chunkErr,
      errorRef: refId,
    };
  }

  componentDidCatch(error, info) {
    console.error("[PayWaka AppErrorBoundary]", error, info);
    if (isChunkLoadError(error)) {
      attemptSafeChunkReload();
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, isChunkError: false, errorRef: "" });
  };

  handleReload = () => {
    try {
      sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    } catch {
      // Ignore
    }
    window.location.reload();
  };

  handleGoHome = () => {
    this.setState({ hasError: false, isChunkError: false, errorRef: "" });
    window.location.assign("/");
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { isChunkError, errorRef } = this.state;

    return (
      <div className="min-h-screen pw-app-canvas flex items-center justify-center p-4 pt-safe pb-safe">
        <div className="pw-glass-hero w-full max-w-md overflow-hidden shadow-2xl">
          <ReceiptStrip />
          <div className="p-6 sm:p-7 space-y-5 text-center">
            <div className="flex items-center justify-between gap-2">
              <ReceiptWordmark
                subtitle={isChunkError ? "APP UPDATE READY" : "RECOVERY MODE"}
              />
              <ReceiptStatusPill
                status={isChunkError ? "pending" : "failed"}
                label={isChunkError ? "UPDATE" : "RECOVERABLE"}
              />
            </div>

            <div className="mx-auto h-14 w-14 pw-tile-gold rounded-pill">
              <AlertTriangle className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl font-extrabold tracking-tight text-foreground">
                {isChunkError
                  ? "A New Version of PayWaka Is Ready"
                  : "Something Unexpected Happened"}
              </h1>
              <p className="text-caption sm:text-sm text-muted-foreground leading-relaxed">
                {isChunkError
                  ? "Your app session fell slightly behind a fresh PayWaka release or lost connection mid-load. Reload to continue seamlessly."
                  : "We caught an unexpected screen error so your account and session remain protected. Try reloading this view or returning home."}
              </p>
            </div>

            <ReceiptPerforation />

            <ReceiptRows>
              <ReceiptRow
                label="Reference"
                value={errorRef || "PWK-RECOVERY"}
                code
              />
              <ReceiptRow
                label="Status"
                value={isChunkError ? "Update Required" : "Session Safe"}
                accent
              />
            </ReceiptRows>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <Button
                type="button"
                onClick={isChunkError ? this.handleReload : this.handleReset}
                className="flex-1 h-11 rounded-pill font-bold"
              >
                {isChunkError ? (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    <span>Reload PayWaka</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-4 w-4" />
                    <span>Try Again</span>
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={this.handleGoHome}
                className="flex-1 h-11 rounded-pill font-semibold"
              >
                <Home className="h-4 w-4" />
                <span>Go Home</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export function AppErrorBoundary({ children }) {
  useEffect(() => {
    const handlePreloadError = (event) => {
      event?.preventDefault?.();
      attemptSafeChunkReload();
    };
    const handleWindowError = (event) => {
      console.error("[PayWaka Runtime Error]", {
        message: String(event?.message || "Script error"),
        filename: String(event?.filename || ""),
        lineno: Number(event?.lineno || 0),
      });
    };
    const handleUnhandledRejection = (event) => {
      const msg = String(event?.reason?.message || event?.reason || "Unhandled promise rejection");
      console.error("[PayWaka Unhandled Rejection]", { message: msg });
    };
    window.addEventListener("vite:preloadError", handlePreloadError);
    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);
    return () => {
      window.removeEventListener("vite:preloadError", handlePreloadError);
      window.removeEventListener("error", handleWindowError);
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
    };
  }, []);

  return <ErrorBoundaryCore>{children}</ErrorBoundaryCore>;
}

export default AppErrorBoundary;
