import { describe, expect, it } from "vitest";
import {
  AGE_GATE_ERROR_MESSAGE,
  MIN_AGE_YEARS,
  calculateAge,
  getMaxAllowedDob,
  validateDateOfBirth,
} from "../ageGate";

describe("ageGate (18+ CBN financial onboarding requirement)", () => {
  const refDate = new Date(2026, 10, 30); // Nov 30, 2026

  it("caps max allowed DOB at today minus 18 years", () => {
    expect(MIN_AGE_YEARS).toBe(18);
    expect(getMaxAllowedDob(refDate)).toBe("2008-11-30");
    expect(getMaxAllowedDob(new Date(2030, 5, 1))).toBe("2012-06-01");
  });

  it("accepts a user who turned 18 on or before referenceDate", () => {
    const exact18 = validateDateOfBirth("2008-11-30", refDate);
    expect(exact18.valid).toBe(true);
    expect(exact18.age).toBe(18);

    const adult = validateDateOfBirth("2001-04-12", refDate);
    expect(adult.valid).toBe(true);
    expect(adult.age).toBe(25);
  });

  it("blocks anyone younger than 18 years old (including 15-17 year olds)", () => {
    const turning18Tomorrow = validateDateOfBirth("2008-12-01", refDate);
    expect(turning18Tomorrow.valid).toBe(false);
    expect(turning18Tomorrow.error).toBe(AGE_GATE_ERROR_MESSAGE);

    const age15 = validateDateOfBirth("2011-11-23", refDate);
    expect(age15.valid).toBe(false);
    expect(age15.error).toBe(AGE_GATE_ERROR_MESSAGE);

    const year2020 = validateDateOfBirth("2020-07-04", refDate);
    expect(year2020.valid).toBe(false);
  });

  it("rejects empty, malformed, future, and pre-1900 dates", () => {
    expect(validateDateOfBirth("", refDate).valid).toBe(false);
    expect(validateDateOfBirth("2008-02-30", refDate).valid).toBe(false);
    expect(validateDateOfBirth("2027-01-01", refDate).valid).toBe(false);
    expect(validateDateOfBirth("1899-12-31", refDate).valid).toBe(false);
    expect(calculateAge("2000-01-01", refDate)).toBe(26);
  });
});
