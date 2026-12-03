import test from "node:test";
import assert from "node:assert/strict";
import {
  matchUserAgainstSanctionsEntry,
  normalizeSanctionsName,
} from "./sanctionsService.js";
import { computeDeviceHash } from "./monitoringService.js";
import { computeKycIdHash } from "./kycService.js";
import {
  normalizeSanctionsRecords,
  parseUnConsolidatedXml,
} from "../../scripts/syncSanctionsList.mjs";

test("parseUnConsolidatedXml & normalizeSanctionsRecords parse UN XML into clean entries", () => {
  const sampleXml = `
    <CONSOLIDATED_LIST>
      <INDIVIDUALS>
        <INDIVIDUAL>
          <DATAID>6908555</DATAID>
          <FIRST_NAME>AHMED</FIRST_NAME>
          <SECOND_NAME>IBRAHIM</SECOND_NAME>
          <THIRD_NAME>KANO</THIRD_NAME>
          <INDIVIDUAL_ALIAS>
            <ALIAS_NAME>Abu Kano</ALIAS_NAME>
          </INDIVIDUAL_ALIAS>
          <INDIVIDUAL_DATE_OF_BIRTH>
            <DATE>1979-04-12</DATE>
          </INDIVIDUAL_DATE_OF_BIRTH>
        </INDIVIDUAL>
      </INDIVIDUALS>
    </CONSOLIDATED_LIST>
  `;

  const parsed = parseUnConsolidatedXml(sampleXml);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].primaryName, "AHMED IBRAHIM KANO");
  assert.deepEqual(parsed[0].aliases, ["Abu Kano"]);
  assert.deepEqual(parsed[0].dobs, ["1979-04-12"]);

  const normalized = normalizeSanctionsRecords(parsed);
  assert.equal(normalized[0].normalizedName, "ahmed ibrahim kano");
  assert.deepEqual(normalized[0].normalizedAliases, ["abu kano"]);
  assert.ok(normalized[0].entryId.startsWith("sanc_"));
});

test("matchUserAgainstSanctionsEntry distinguishes exact Name+DOB, dobHash, and name-only", () => {
  const pepper = "test-pepper-123";
  const entry = {
    id: "sanc_1",
    primaryName: "Bello Danjuma Musa",
    normalizedName: normalizeSanctionsName("Bello Danjuma Musa"),
    normalizedAliases: [normalizeSanctionsName("Bello Musa")],
    dobs: ["1982-07-19"],
  };

  const exactDob = matchUserAgainstSanctionsEntry(
    { firstName: "Bello", lastName: "Musa", dob: "1982-07-19", pepper },
    entry,
  );
  assert.equal(exactDob.matched, true);
  assert.equal(exactDob.matchType, "exact_name_and_dob");
  assert.equal(exactDob.shouldAutoLock, true);

  const hashDob = matchUserAgainstSanctionsEntry(
    {
      firstName: "Bello",
      middleName: "Danjuma",
      lastName: "Musa",
      dobHash: computeKycIdHash("DOB", "1982-07-19", pepper),
      pepper,
    },
    entry,
  );
  assert.equal(hashDob.matched, true);
  assert.equal(hashDob.matchType, "exact_name_and_dob");
  assert.equal(hashDob.shouldAutoLock, true);

  const nameOnly = matchUserAgainstSanctionsEntry(
    { firstName: "Bello", lastName: "Musa", dob: "1995-01-01", pepper },
    entry,
  );
  assert.equal(nameOnly.matched, true);
  assert.equal(nameOnly.matchType, "name_only");
  assert.equal(nameOnly.shouldAutoLock, false);

  const noMatch = matchUserAgainstSanctionsEntry(
    { firstName: "Chinedu", lastName: "Okafor", dob: "1982-07-19", pepper },
    entry,
  );
  assert.equal(noMatch.matched, false);
});

test("computeDeviceHash is deterministic and strips raw installId", () => {
  const rawInstallId = "install-uuid-99887766";
  const hashA = computeDeviceHash(rawInstallId, "Mozilla/5.0", "pepper-xyz");
  const hashB = computeDeviceHash(rawInstallId, "Mozilla/5.0", "pepper-xyz");
  assert.equal(hashA, hashB);
  assert.equal(hashA.length, 64);
  assert.equal(hashA.includes(rawInstallId), false);
});
