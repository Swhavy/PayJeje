import { describe, expect, it } from "vitest";
import {
  validateAllSignupSteps,
  validateSignupPhone,
  validateSignupStep,
} from "../signupValidation";

const validField = {
  email: "divine.test@gmail.com",
  userName: "Swhavy_01",
  password: "Password123",
  confirmPassword: "Password123",
  firstName: "Divine",
  lastName: "Anyanechi",
  phone: "0801 234 5678",
  dateOfBirth: "2000-05-14",
  gender: "male",
  terms: true,
};

describe("signupValidation (anti-step-skipping & strict field validation)", () => {
  it("validates phone numbers cleanly for local and E.164 formats", () => {
    expect(validateSignupPhone("0801 234 5678")).toEqual({
      valid: true,
      normalized: "08012345678",
      error: null,
    });
    expect(validateSignupPhone("+234 801-234-5678")).toEqual({
      valid: true,
      normalized: "+2348012345678",
      error: null,
    });

    expect(validateSignupPhone("").valid).toBe(false);
    expect(validateSignupPhone("   ").valid).toBe(false);
    expect(validateSignupPhone("080123").valid).toBe(false);
    expect(validateSignupPhone("0801abc5678").valid).toBe(false);
    expect(validateSignupPhone("080+12345678").valid).toBe(false);
    expect(validateSignupPhone("1234567890123456").valid).toBe(false);
  });

  it("enforces all Step 1 fields including username, password strength, and confirmation", () => {
    expect(validateSignupStep(1, validField).valid).toBe(true);

    const blankRes = validateSignupStep(1, {
      email: "  ",
      userName: "   ",
      password: "123",
      confirmPassword: "",
    });
    expect(blankRes.valid).toBe(false);
    expect(blankRes.errors.email).toBeTruthy();
    expect(blankRes.errors.userName).toBeTruthy();
    expect(blankRes.errors.password).toBeTruthy();
    expect(blankRes.errors.confirmPassword).toBeTruthy();

    const shortUsername = validateSignupStep(1, { ...validField, userName: "ab" });
    expect(shortUsername.valid).toBe(false);
    expect(shortUsername.errors.userName).toBeTruthy();

    const badCharsUsername = validateSignupStep(1, { ...validField, userName: "bad name!" });
    expect(badCharsUsername.valid).toBe(false);
    expect(badCharsUsername.errors.userName).toBeTruthy();

    const mismatch = validateSignupStep(1, { ...validField, confirmPassword: "OtherPassword1" });
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errors.confirmPassword).toBe("Passwords do not match");
  });

  it("enforces all Step 2 fields including trimmed names, phone, 18+ DOB, and gender", () => {
    expect(validateSignupStep(2, validField).valid).toBe(true);

    const missingStep2 = validateSignupStep(2, {
      ...validField,
      firstName: "   ",
      lastName: "A",
      phone: "",
      dateOfBirth: "2012-01-01",
      gender: "",
    });
    expect(missingStep2.valid).toBe(false);
    expect(missingStep2.errors.firstName).toBeTruthy();
    expect(missingStep2.errors.lastName).toBeTruthy();
    expect(missingStep2.errors.phone).toBeTruthy();
    expect(missingStep2.errors.dateOfBirth).toBeTruthy();
    expect(missingStep2.errors.gender).toBeTruthy();
  });

  it("enforces Step 3 legal terms acceptance strictly", () => {
    expect(validateSignupStep(3, validField).valid).toBe(true);
    expect(validateSignupStep(3, { ...validField, terms: false }).valid).toBe(false);
    expect(validateSignupStep(3, { ...validField, terms: undefined }).valid).toBe(false);
  });

  it("requires Steps 2 and 3 even for Google OAuth onboarding", () => {
    const googleField = {
      email: "divine@gmail.com",
      userName: "",
      password: "",
      confirmPassword: "",
      firstName: "Divine",
      lastName: "Anyanechi",
      phone: "08012345678",
      dateOfBirth: "2000-01-01",
      gender: "male",
      terms: true,
    };

    expect(
      validateAllSignupSteps(googleField, { isGoogleOnboarding: true }),
    ).toEqual({
      valid: true,
      firstInvalidStep: null,
      errors: {},
    });

    const incompleteGoogle = validateAllSignupSteps(
      { ...googleField, phone: "", terms: false },
      { isGoogleOnboarding: true },
    );
    expect(incompleteGoogle.valid).toBe(false);
    expect(incompleteGoogle.firstInvalidStep).toBe(2);
    expect(incompleteGoogle.errors.phone).toBeTruthy();
    expect(incompleteGoogle.errors.terms).toBeTruthy();
  });

  it("returns the earliest failing step in validateAllSignupSteps", () => {
    const step1Fail = validateAllSignupSteps({
      ...validField,
      userName: "",
      terms: false,
    });
    expect(step1Fail.valid).toBe(false);
    expect(step1Fail.firstInvalidStep).toBe(1);
    expect(step1Fail.errors.userName).toBeTruthy();
    expect(step1Fail.errors.terms).toBeTruthy();

    const step2Fail = validateAllSignupSteps({
      ...validField,
      gender: "",
      terms: false,
    });
    expect(step2Fail.valid).toBe(false);
    expect(step2Fail.firstInvalidStep).toBe(2);

    const step3Fail = validateAllSignupSteps({
      ...validField,
      terms: false,
    });
    expect(step3Fail.valid).toBe(false);
    expect(step3Fail.firstInvalidStep).toBe(3);
  });
});
