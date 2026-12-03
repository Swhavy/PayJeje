import test from "node:test";
import assert from "node:assert/strict";
import {
  computeAccountCacheId,
  computeBankAccountNameMatch,
  maskAccountNumber,
  normalizeAccountNameTokens,
} from "./bankAccountService.js";

test("maskAccountNumber preserves only the last 4 digits", () => {
  assert.equal(maskAccountNumber("0123456789"), "******6789");
  assert.equal(maskAccountNumber("123"), "****");
  assert.equal(maskAccountNumber(""), "****");
});

test("computeAccountCacheId is deterministic and omits raw account numbers", () => {
  const acct = "0123456789";
  const idA = computeAccountCacheId("058", acct);
  const idB = computeAccountCacheId("058", acct);
  const idDifferentBank = computeAccountCacheId("044", acct);

  assert.equal(idA, idB);
  assert.notEqual(idA, idDifferentBank);
  assert.ok(idA.startsWith("acct_"));
  assert.equal(idA.includes(acct), false);
});

test("normalizeAccountNameTokens strips diacritics, punctuation, and honorifics", () => {
  assert.deepEqual(
    normalizeAccountNameTokens("MR. ADÉWÁLÉ-OKONKWO, CHUKWU"),
    ["adewale", "okonkwo", "chukwu"],
  );
  assert.deepEqual(
    normalizeAccountNameTokens("PayWaka - Alhaji Musa Ibrahim"),
    ["musa", "ibrahim"],
  );
});

test("computeBankAccountNameMatch compares verified KYC names with bank holder names", () => {
  const exact = computeBankAccountNameMatch({
    resolvedAccountName: "OKONKWO CHUKWUEMEKA JOHN",
    userNames: {
      verifiedFirstName: "Chukwuemeka",
      verifiedMiddleName: "John",
      verifiedLastName: "Okonkwo",
    },
  });
  assert.equal(exact.nameMatchesUser, true);
  assert.ok(exact.overlapCount >= 2);

  const twoTokenSwapped = computeBankAccountNameMatch({
    resolvedAccountName: "Mr. Ibrahim Musa",
    userNames: {
      verifiedFirstName: "Musa",
      verifiedLastName: "Ibrahim",
    },
  });
  assert.equal(twoTokenSwapped.nameMatchesUser, true);

  const mismatch = computeBankAccountNameMatch({
    resolvedAccountName: "Tunde Bakare",
    userNames: {
      verifiedFirstName: "Musa",
      verifiedLastName: "Ibrahim",
    },
  });
  assert.equal(mismatch.nameMatchesUser, false);
  assert.equal(mismatch.overlapCount, 0);

  const missingResolved = computeBankAccountNameMatch({
    resolvedAccountName: "",
    userNames: { verifiedFirstName: "Musa", verifiedLastName: "Ibrahim" },
  });
  assert.equal(missingResolved.nameMatchesUser, null);

  const missingUser = computeBankAccountNameMatch({
    resolvedAccountName: "Musa Ibrahim",
    userNames: {},
  });
  assert.equal(missingUser.nameMatchesUser, null);
});
