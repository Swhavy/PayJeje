/**
 * Shared Firebase Auth error logging, classification, and user-friendly message mapping.
 */

export function logAuthError(context, error) {
  const details = {
    code: error?.code ?? null,
    message: error?.message ?? String(error),
    name: error?.name ?? null,
    customData: error?.customData ?? null,
    serverResponse:
      error?.customData?._tokenResponse ??
      error?.customData?.serverResponse ??
      null,
    stack: error?.stack ?? null,
  };
  console.error(`[PayWaka Auth Error][${context}]`, details, error);
  return details;
}

export function isPopupFallbackError(error) {
  const code = String(error?.code || "");
  return (
    code === "auth/popup-blocked" ||
    code === "auth/operation-not-supported-in-this-environment"
  );
}

export function isPopupCancelledError(error) {
  const code = String(error?.code || "");
  return (
    code === "auth/popup-closed-by-user" ||
    code === "auth/cancelled-popup-request"
  );
}

function getFallbackAuthMessage(flow, providerName) {
  if (flow === "signup") {
    return "Couldn't create your account right now. Please try again.";
  }
  if (flow === "google") {
    return `Couldn't sign in with ${providerName} right now. Please try again.`;
  }
  return "Unable to sign in right now. Please check your credentials and try again.";
}

export function getFriendlyAuthErrorMessage(
  error,
  { flow = "signup", providerName = "Google" } = {},
) {
  const code = String(error?.code || "");
  const msgLower = String(error?.message || "").toLowerCase();

  if (
    code === "functions/permission-denied" ||
    code === "permission-denied" ||
    msgLower.includes("account has been closed")
  ) {
    return "This PayWaka account has been closed. Please contact support@paywakaapp.com for assistance.";
  }

  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/weak-password":
      return "Your password is too weak. Please choose a stronger password.";
    case "auth/user-not-found":
      return "No account found with this email. Please check and try again.";
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Incorrect email or password. Please check and try again.";
    case "auth/user-disabled":
      return "This PayWaka account has been disabled or closed. Please contact support@paywakaapp.com.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "Connection interrupted. Please check your internet connection and try again.";
    case "auth/unauthorized-domain":
      return "Sign-in is not authorized on this domain yet. Please contact support@paywakaapp.com.";
    case "auth/popup-blocked":
      return "Your browser blocked the sign-in window. Redirecting you to continue...";
    case "auth/operation-not-allowed":
      return "This sign-in method is currently unavailable. Please try another option.";
    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using a different sign-in method. Sign in with your email and password instead.";
    case "auth/recaptcha-not-enabled":
    case "auth/captcha-check-failed":
    case "auth/internal-error":
      return getFallbackAuthMessage(flow, providerName);
    default:
      return getFallbackAuthMessage(flow, providerName);
  }
}
