import { describe, it, expect, vi, afterEach } from "vitest";
import {
  getFriendlyAuthErrorMessage,
  isPopupCancelledError,
  isPopupFallbackError,
  logAuthError,
} from "./authErrors";

describe("authErrors utilities", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps unknown and numeric Firebase Auth codes like auth/error-code:-47 to friendly flow messages", () => {
    const err47 = {
      code: "auth/error-code:-47",
      message: "Firebase: Error (auth/error-code:-47).",
    };

    const signupMsg = getFriendlyAuthErrorMessage(err47, { flow: "signup" });
    expect(signupMsg).toBe("Couldn't create your account right now. Please try again.");
    expect(signupMsg).not.toContain("-47");

    const googleMsg = getFriendlyAuthErrorMessage(err47, {
      flow: "google",
      providerName: "Google",
    });
    expect(googleMsg).toBe("Couldn't sign in with Google right now. Please try again.");

    const loginMsg = getFriendlyAuthErrorMessage(err47, { flow: "login" });
    expect(loginMsg).toBe(
      "Unable to sign in right now. Please check your credentials and try again.",
    );
  });

  it("maps known Firebase Auth error codes to user-friendly messages", () => {
    expect(
      getFriendlyAuthErrorMessage({ code: "auth/email-already-in-use" }),
    ).toBe("An account with this email already exists. Try signing in instead.");

    expect(
      getFriendlyAuthErrorMessage({ code: "auth/weak-password" }),
    ).toBe("Your password is too weak. Please choose a stronger password.");

    expect(
      getFriendlyAuthErrorMessage({ code: "auth/unauthorized-domain" }),
    ).toBe(
      "Sign-in is not authorized on this domain yet. Please contact support@paywakaapp.com.",
    );

    expect(
      getFriendlyAuthErrorMessage({ code: "auth/popup-blocked" }),
    ).toBe(
      "Your browser blocked the sign-in window. Redirecting you to continue...",
    );

    expect(
      getFriendlyAuthErrorMessage({ code: "auth/network-request-failed" }),
    ).toBe(
      "Connection interrupted. Please check your internet connection and try again.",
    );

    expect(
      getFriendlyAuthErrorMessage({ code: "auth/too-many-requests" }),
    ).toBe("Too many attempts. Please wait a few minutes and try again.");

    expect(
      getFriendlyAuthErrorMessage({ code: "auth/user-disabled" }),
    ).toBe(
      "This PayWaka account has been disabled or closed. Please contact support@paywakaapp.com.",
    );

    expect(
      getFriendlyAuthErrorMessage({
        code: "functions/permission-denied",
        message: "This PayWaka account has been closed.",
      }),
    ).toBe(
      "This PayWaka account has been closed. Please contact support@paywakaapp.com for assistance.",
    );
  });

  it("detects popup fallback vs popup cancelled error codes cleanly", () => {
    expect(isPopupFallbackError({ code: "auth/popup-blocked" })).toBe(true);
    expect(
      isPopupFallbackError({
        code: "auth/operation-not-supported-in-this-environment",
      }),
    ).toBe(true);
    expect(isPopupFallbackError({ code: "auth/popup-closed-by-user" })).toBe(
      false,
    );

    expect(isPopupCancelledError({ code: "auth/popup-closed-by-user" })).toBe(
      true,
    );
    expect(isPopupCancelledError({ code: "auth/cancelled-popup-request" })).toBe(
      true,
    );
    expect(isPopupCancelledError({ code: "auth/popup-blocked" })).toBe(false);
  });

  it("logs structured auth error details including customData and serverResponse", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const rawError = {
      name: "FirebaseError",
      code: "auth/error-code:-47",
      message: "Firebase: Error (auth/error-code:-47).",
      customData: {
        _tokenResponse: { error: { code: 500, message: "INTERNAL" } },
      },
      stack: "Error: ...",
    };

    const details = logAuthError("email_signup", rawError);
    expect(details).toEqual({
      code: "auth/error-code:-47",
      message: "Firebase: Error (auth/error-code:-47).",
      name: "FirebaseError",
      customData: rawError.customData,
      serverResponse: { error: { code: 500, message: "INTERNAL" } },
      stack: "Error: ...",
    });
    expect(spy).toHaveBeenCalledWith(
      "[PayWaka Auth Error][email_signup]",
      details,
      rawError,
    );
  });
});
