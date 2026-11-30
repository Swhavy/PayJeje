/**
 * Mobile-safe clipboard helper.
 * Attempts the async Clipboard API in secure contexts and gracefully falls back
 * to a read-only offscreen textarea + document.execCommand("copy") for mobile
 * WebViews, iOS Safari transient activation quirks, and HTTP LAN origins.
 */
export async function copyToClipboard(text) {
  const value = String(text ?? "").trim();
  if (!value) {
    return { ok: false, method: "none" };
  }

  // Primary path: modern async Clipboard API in secure contexts
  if (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(value);
      return { ok: true, method: "clipboard-api" };
    } catch {
      // Fall through to synchronous execCommand fallback
    }
  }

  // Fallback path: offscreen readonly textarea with 16px font (prevents iOS zoom)
  if (typeof document === "undefined" || !document.body) {
    return { ok: false, method: "none" };
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.width = "2em";
  textarea.style.height = "2em";
  textarea.style.padding = "0";
  textarea.style.border = "none";
  textarea.style.outline = "none";
  textarea.style.boxShadow = "none";
  textarea.style.background = "transparent";
  textarea.style.opacity = "0";
  textarea.style.fontSize = "16px";
  textarea.style.pointerEvents = "none";

  const activeElement = document.activeElement;
  const selection = typeof window !== "undefined" ? window.getSelection?.() : null;
  const savedRanges = [];
  if (selection && selection.rangeCount > 0) {
    for (let i = 0; i < selection.rangeCount; i++) {
      savedRanges.push(selection.getRangeAt(i));
    }
  }

  try {
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, value.length);

    const copied =
      typeof document.execCommand === "function"
        ? Boolean(document.execCommand("copy"))
        : false;
    return { ok: copied, method: copied ? "exec-command" : "none" };
  } catch {
    return { ok: false, method: "none" };
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    if (selection) {
      try {
        selection.removeAllRanges();
        savedRanges.forEach((range) => selection.addRange(range));
      } catch {
        // Ignore selection restore errors
      }
    }
    if (activeElement && typeof activeElement.focus === "function") {
      try {
        activeElement.focus({ preventScroll: true });
      } catch {
        // Ignore focus restore errors
      }
    }
  }
}
