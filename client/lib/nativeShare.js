/**
 * Shared native Web Share API orchestration with desktop silent-drop detection
 * and native OS desktop app protocol launch helpers (whatsapp://, tg://, mailto:).
 */

/**
 * Invokes `navigator.share(payload)` synchronously on the calling click gesture and
 * classifies the real outcome so desktop silent-drops are detected instead of stalling UX.
 *
 * @param {ShareData} payload
 * @param {{ focusTimeoutMs?: number, blockingThresholdMs?: number }} [options]
 * @returns {Promise<{ status: "completed" | "handed_off" | "silent_drop" | "cancelled" | "unsupported" | "error", error?: unknown }>}
 */
export async function attemptNativeShare(
  payload,
  { focusTimeoutMs = 350, blockingThresholdMs = 350 } = {},
) {
  if (
    !payload ||
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function"
  ) {
    return { status: "unsupported" };
  }

  if (
    Array.isArray(payload.files) &&
    payload.files.length > 0 &&
    typeof navigator.canShare === "function"
  ) {
    let canShareFiles = false;
    try {
      canShareFiles = navigator.canShare(payload);
    } catch {
      canShareFiles = false;
    }
    if (!canShareFiles) {
      return { status: "unsupported" };
    }
  }

  let osFocused = false;
  const markFocused = () => {
    osFocused = true;
  };
  const hasWindow =
    typeof window !== "undefined" && typeof window.addEventListener === "function";
  const hasDocument =
    typeof document !== "undefined" && typeof document.addEventListener === "function";

  if (hasWindow) {
    window.addEventListener("blur", markFocused, { once: true });
  }
  if (hasDocument) {
    document.addEventListener("visibilitychange", markFocused, { once: true });
  }

  const cleanup = () => {
    if (hasWindow && typeof window.removeEventListener === "function") {
      window.removeEventListener("blur", markFocused);
    }
    if (hasDocument && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", markFocused);
    }
  };

  const hasLostFocus = () =>
    osFocused ||
    (typeof document !== "undefined" &&
      typeof document.hasFocus === "function" &&
      !document.hasFocus());

  const startedAt = Date.now();
  try {
    await navigator.share(payload);
    const elapsedMs = Date.now() - startedAt;

    // On mobile (Android/iOS/macOS), navigator.share resolves only after user interaction finishes.
    if (elapsedMs >= blockingThresholdMs) {
      cleanup();
      return { status: "completed" };
    }

    // On desktop Windows, give the OS share flyout a brief window to claim focus before concluding drop.
    if (!hasLostFocus() && focusTimeoutMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, focusTimeoutMs));
    }

    const handedOff = hasLostFocus();
    cleanup();
    return { status: handedOff ? "handed_off" : "silent_drop" };
  } catch (err) {
    cleanup();
    if (err?.name === "AbortError") {
      return { status: "cancelled" };
    }
    return { status: "error", error: err };
  }
}

/**
 * Builds native OS desktop app protocol URIs (WhatsApp Desktop, Telegram Desktop, default Mail).
 */
export function buildDesktopAppShareUrls({ title = "PayWaka", text = "", url = "" } = {}) {
  const cleanText = String(text || title || "").trim();
  const cleanUrl = String(url || "").trim();
  const combinedText = [cleanText, cleanUrl].filter(Boolean).join("\n");

  return {
    whatsapp: `whatsapp://send?text=${encodeURIComponent(combinedText)}`,
    telegram: cleanUrl
      ? `tg://msg_url?url=${encodeURIComponent(cleanUrl)}&text=${encodeURIComponent(cleanText)}`
      : `tg://msg?text=${encodeURIComponent(cleanText)}`,
    mail: `mailto:?subject=${encodeURIComponent(String(title || "PayWaka"))}&body=${encodeURIComponent(combinedText)}`,
  };
}

/**
 * Triggers a native desktop protocol URL without opening blank browser tabs.
 */
export function launchDesktopAppProtocol(protocolUrl) {
  if (!protocolUrl || typeof document === "undefined" || !document.body) {
    return false;
  }
  const anchor = document.createElement("a");
  anchor.href = protocolUrl;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return true;
}
