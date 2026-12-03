import { validateAndCanonicalizeEmail } from "@shared/emailCanonicalizer";
import { validateDateOfBirth } from "./ageGate";

const USERNAME_RE = /^[A-Za-z0-9._-]+$/;
const ALLOWED_PHONE_CHARS_RE = /^[+\d\s()-]+$/;
const VALID_GENDERS = new Set(["male", "female"]);

/**
 * Validates and normalizes a phone number entered during PayWaka signup.
 * Accepts 10-15 digits with optional leading `+` and spaces/hyphens/parentheses.
 */
export function validateSignupPhone(rawPhone) {
  const trimmed = String(rawPhone || "").trim();
  if (!trimmed) {
    return { valid: false, normalized: "", error: "Phone number is required" };
  }

  if (!ALLOWED_PHONE_CHARS_RE.test(trimmed)) {
    return {
      valid: false,
      normalized: "",
      error: "Phone number contains invalid characters",
    };
  }

  // Only allow `+` as the leading character if present
  const plusIndex = trimmed.indexOf("+");
  if (plusIndex > 0 || trimmed.lastIndexOf("+") > 0) {
    return {
      valid: false,
      normalized: "",
      error: "Please enter a valid phone number",
    };
  }

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) {
    return {
      valid: false,
      normalized: "",
      error: "Phone number must contain between 10 and 15 digits",
    };
  }

  const normalized = trimmed.startsWith("+") ? `+${digits}` : digits;
  return { valid: true, normalized, error: null };
}

/**
 * Validates a single step of the 3-step PayWaka signup flow.
 * When `isGoogleOnboarding` is true, Step 1 (email/password) is already satisfied
 * via Google OAuth and Steps 2 and 3 remain mandatory.
 */
export function validateSignupStep(
  step,
  field = {},
  { isGoogleOnboarding = false } = {},
) {
  const errors = {};

  if (step === 1 && !isGoogleOnboarding) {
    const emailCheck = validateAndCanonicalizeEmail(field.email);
    if (!emailCheck.valid) {
      errors.email = emailCheck.message;
    }

    const trimmedUserName = String(field.userName || "").trim();
    if (!trimmedUserName) {
      errors.userName = "Username is required";
    } else if (trimmedUserName.length < 3 || trimmedUserName.length > 30) {
      errors.userName = "Username must be between 3 and 30 characters";
    } else if (!USERNAME_RE.test(trimmedUserName)) {
      errors.userName =
        "Username may only contain letters, numbers, dots, underscores, and hyphens";
    }

    const password = String(field.password || "");
    const confirmPassword = String(field.confirmPassword || "");
    if (!password) {
      errors.password = "Password is required";
    } else if (password.length < 8) {
      errors.password = "Password must be at least 8 characters";
    }

    if (!confirmPassword) {
      errors.confirmPassword = "Confirm password is required";
    } else if (password !== confirmPassword) {
      errors.confirmPassword = "Passwords do not match";
    }
  }

  if (step === 2) {
    const trimmedFirst = String(field.firstName || "").trim();
    const trimmedLast = String(field.lastName || "").trim();

    if (!trimmedFirst) {
      errors.firstName = "First name is required";
    } else if (trimmedFirst.length < 2) {
      errors.firstName = "First name must be at least 2 characters";
    }

    if (!trimmedLast) {
      errors.lastName = "Last name is required";
    } else if (trimmedLast.length < 2) {
      errors.lastName = "Last name must be at least 2 characters";
    }

    const phoneCheck = validateSignupPhone(field.phone);
    if (!phoneCheck.valid) {
      errors.phone = phoneCheck.error;
    }

    const dobCheck = validateDateOfBirth(field.dateOfBirth);
    if (!dobCheck.valid) {
      errors.dateOfBirth = dobCheck.error;
    }

    const gender = String(field.gender || "").trim().toLowerCase();
    if (!VALID_GENDERS.has(gender)) {
      errors.gender = "Please select your gender";
    }
  }

  if (step === 3) {
    if (field.terms !== true) {
      errors.terms = "You must accept the Terms of Service and Privacy Policy";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Validates all required signup steps in sequence and returns merged errors
 * alongside the earliest failing step number.
 */
export function validateAllSignupSteps(
  field = {},
  { isGoogleOnboarding = false } = {},
) {
  const steps = isGoogleOnboarding ? [2, 3] : [1, 2, 3];
  const mergedErrors = {};
  let firstInvalidStep = null;

  for (const stepNum of steps) {
    const res = validateSignupStep(stepNum, field, { isGoogleOnboarding });
    if (!res.valid) {
      if (firstInvalidStep === null) {
        firstInvalidStep = stepNum;
      }
      Object.assign(mergedErrors, res.errors);
    }
  }

  return {
    valid: firstInvalidStep === null,
    firstInvalidStep,
    errors: mergedErrors,
  };
}
