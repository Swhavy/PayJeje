export const MIN_AGE_YEARS = 15;
export const MAX_BIRTH_YEAR = 2011;
export const MIN_BIRTH_YEAR = 1900;

export const AGE_GATE_ERROR_MESSAGE =
  "You must be at least 15 years old (born in 2011 or earlier) to create a PayWaka account.";

/**
 * Parse a YYYY-MM-DD date string strictly into local calendar parts.
 * Returns null for malformed strings or invalid calendar dates (e.g. 2011-02-30).
 */
export function parseDobParts(dobStr) {
  if (typeof dobStr !== "string") return null;
  const trimmed = dobStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const candidate = new Date(year, month - 1, day);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return null;
  }

  return { year, month, day, date: candidate };
}

/**
 * Computes whole-year age at `referenceDate`.
 */
export function calculateAge(dobStr, referenceDate = new Date()) {
  const parts = parseDobParts(dobStr);
  if (!parts) return null;

  let age = referenceDate.getFullYear() - parts.year;
  const monthDiff = referenceDate.getMonth() + 1 - parts.month;
  if (monthDiff < 0 || (monthDiff === 0 && referenceDate.getDate() < parts.day)) {
    age -= 1;
  }
  return age;
}

/**
 * Returns the maximum allowed YYYY-MM-DD value for `<input type="date">`,
 * enforcing both the rolling 15-year minimum and the hard 2011 birth-year ceiling.
 */
export function getMaxAllowedDob(referenceDate = new Date()) {
  const cutoffYear = referenceDate.getFullYear() - MIN_AGE_YEARS;
  const cutoffMonth = referenceDate.getMonth() + 1;
  const cutoffDay = referenceDate.getDate();

  const rollingMax = new Date(cutoffYear, cutoffMonth - 1, cutoffDay);
  const hardCeiling = new Date(MAX_BIRTH_YEAR, 11, 31);
  const effective = rollingMax < hardCeiling ? rollingMax : hardCeiling;

  const yyyy = String(effective.getFullYear()).padStart(4, "0");
  const mm = String(effective.getMonth() + 1).padStart(2, "0");
  const dd = String(effective.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Validates Date of Birth for PayWaka onboarding (15+ years & born in 2011 or earlier).
 */
export function validateDateOfBirth(dobStr, referenceDate = new Date()) {
  if (!dobStr || !String(dobStr).trim()) {
    return { valid: false, error: "Date of birth is required" };
  }

  const parts = parseDobParts(String(dobStr));
  if (!parts) {
    return { valid: false, error: "Please enter a valid date of birth" };
  }

  const todayEnd = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    23,
    59,
    59,
    999,
  );

  if (parts.date > todayEnd) {
    return { valid: false, error: "Date of birth cannot be in the future" };
  }

  if (parts.year < MIN_BIRTH_YEAR) {
    return { valid: false, error: "Please enter a valid birth year (1900 or later)" };
  }

  if (parts.year > MAX_BIRTH_YEAR) {
    return { valid: false, error: AGE_GATE_ERROR_MESSAGE };
  }

  const age = calculateAge(dobStr, referenceDate);
  if (age === null || age < MIN_AGE_YEARS) {
    return { valid: false, error: AGE_GATE_ERROR_MESSAGE };
  }

  return { valid: true, age, error: null };
}
