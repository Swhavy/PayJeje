import { describe, expect, it } from "vitest";
import {
  AGE_GATE_ERROR_MESSAGE,
  calculateAge,
  getMaxAllowedDob,
  validateDateOfBirth,
} from "../ageGate";

describe("ageGate (15+ and <= 2011 cutoff)", () => {
  const refDate = new Date(2026, 10, 23); // Nov 23, 2026

  it("caps max allowed DOB at today minus 15 years (<= 2011)", () => {
    expect(getMaxAllowedDob(refDate)).toBe("2011-11-23");
    // Even if referenceDate were in 2030, MAX_BIRTH_YEAR = 2011 caps it
    expect(getMaxAllowedDob(new Date(2030, 5, 1))).toBe("2011-12-31");
  });

  it("accepts a user who turned 15 on or before referenceDate in 2011", () => {
    const exact15 = validateDateOfBirth("2011-11-23", refDate);
    expect(exact15.valid).toBe(true);
    expect(exact15.age).toBe(15);

    const adult = validateDateOfBirth("2001-04-12", refDate);
    expect(adult.valid).toBe(true);
    expect(adult.age).toBe(25);
  });

  it("blocks anyone born after 2011 or younger than 15 years old", () => {
    const late2011 = validateDateOfBirth("2011-12-15", refDate);
    expect(late2011.valid).toBe(false);
    expect(late2011.error).toBe(AGE_GATE_ERROR_MESSAGE);

    const year2012 = validateDateOfBirth("2012-01-01", refDate);
    expect(year2012.valid).toBe(false);
    expect(year2012.error).toBe(AGE_GATE_ERROR_MESSAGE);

    const year2020 = validateDateOfBirth("2020-07-04", refDate);
    expect(year2020.valid).toBe(false);
  });

  it("rejects empty, malformed, future, and pre-1900 dates", () => {
    expect(validateDateOfBirth("", refDate).valid).toBe(false);
    expect(validateDateOfBirth("2011-02-30", refDate).valid).toBe(false);
    expect(validateDateOfBirth("2027-01-01", refDate).valid).toBe(false);
    expect(validateDateOfBirth("1899-12-31", refDate).valid).toBe(false);
    expect(calculateAge("2000-01-01", refDate)).toBe(26);
  });
});
