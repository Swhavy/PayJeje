/**
 * Client helpers for PayWaka account recovery & password reset flows.
 */

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

export function maskEmail(email) {
  const clean = String(email || "").trim();
  const atIndex = clean.indexOf("@");
  if (atIndex <= 0) return clean;
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local.slice(0, 2)}${"*".repeat(Math.min(5, local.length - 2))}@${domain}`;
}

export function evaluatePasswordStrength(password) {
  const value = String(password || "");
  const checks = {
    minLength: value.length >= 8,
    hasLetter: /[A-Za-z]/.test(value),
    hasNumberOrSymbol: /[\d\W_]/.test(value),
    hasMixedCase: /[a-z]/.test(value) && /[A-Z]/.test(value),
  };

  let score = 0;
  if (checks.minLength) score += 1;
  if (checks.hasLetter) score += 1;
  if (checks.hasNumberOrSymbol) score += 1;
  if (checks.hasMixedCase && value.length >= 10) score += 1;

  const label =
    score <= 1 ? "Weak" : score === 2 ? "Fair" : score === 3 ? "Good" : "Strong";

  const isValid = checks.minLength && checks.hasLetter && checks.hasNumberOrSymbol;

  return { score, label, checks, isValid };
}

export function parseAuthActionParams(searchString = "") {
  const params = new URLSearchParams(searchString || "");
  return {
    mode: String(params.get("mode") || "resetPassword").trim(),
    oobCode: String(params.get("oobCode") || "").trim(),
    portal:
      String(params.get("portal") || "customer").trim().toLowerCase() === "merchant"
        ? "merchant"
        : "customer",
    email: String(params.get("email") || "").trim(),
    continueUrl: String(params.get("continueUrl") || "").trim(),
  };
}

export function isNetworkError(error) {
  const code = String(error?.code || "").toLowerCase();
  const msg = String(error?.message || "").toLowerCase();
  return (
    code.includes("network-request-failed") ||
    code.includes("unavailable") ||
    msg.includes("network") ||
    msg.includes("failed to fetch") ||
    msg.includes("offline")
  );
}

export function mapAuthActionError(error) {
  const rawCode = String(error?.code || "");
  const code = rawCode.replace(/^functions\//, "").replace(/^auth\//, "");
  const rawMsg = String(error?.message || "").replace(/^FirebaseError:\s*/i, "").trim();

  if (isNetworkError(error)) {
    return {
      code: rawCode || "network-error",
      title: "Connection Interrupted",
      message: "We couldn't reach PayWaka servers. Check your internet connection and try again.",
      canRequestNewLink: false,
      isNetwork: true,
    };
  }

  if (code === "expired-action-code") {
    return {
      code: rawCode,
      title: "Recovery Link Expired",
      message: "This password reset link has expired for your protection. Request a fresh link to continue.",
      canRequestNewLink: true,
      isNetwork: false,
    };
  }

  if (code === "invalid-action-code") {
    return {
      code: rawCode,
      title: "Link Already Used or Invalid",
      message: "This recovery link has already been used or is incomplete. Request a fresh password reset email below.",
      canRequestNewLink: true,
      isNetwork: false,
    };
  }

  if (code === "weak-password") {
    return {
      code: rawCode,
      title: "Choose a Stronger Password",
      message: "Your new password must be at least 8 characters and include letters and numbers or symbols.",
      canRequestNewLink: false,
      isNetwork: false,
    };
  }

  if (code === "user-disabled") {
    return {
      code: rawCode,
      title: "Account Restricted",
      message: "This account is currently disabled. Please contact PayWaka Support for assistance.",
      canRequestNewLink: false,
      isNetwork: false,
    };
  }

  if (code === "too-many-requests" || code === "resource-exhausted") {
    return {
      code: rawCode,
      title: "Please Wait a Moment",
      message: rawMsg || "Too many recovery attempts right now. Please wait briefly and try again.",
      canRequestNewLink: false,
      isNetwork: false,
    };
  }

  return {
    code: rawCode || "unknown",
    title: "Unable to Complete Recovery",
    message: rawMsg || "Something went wrong while verifying your recovery request. Please try again.",
    canRequestNewLink: true,
    isNetwork: false,
  };
}
