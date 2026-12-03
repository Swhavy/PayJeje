import test from "node:test";
import assert from "node:assert/strict";
import { validateKycStoragePath } from "./kycUpgradeService.js";
import { computeFiveYearRetentionDate } from "./accountClosureService.js";
import { createKycProvider } from "./kycProvider.js";

test("validateKycStoragePath accepts owner upload paths and rejects traversal or cross-UID paths", () => {
  assert.equal(
    validateKycStoragePath("kyc_documents/usr_123/req_abc1/gov_id.jpg", "usr_123"),
    true,
  );
  assert.equal(
    validateKycStoragePath("kyc_documents/usr_123/req_abc1/selfie_liveness.mp4", "usr_123"),
    true,
  );

  // Cross-UID attempt
  assert.equal(
    validateKycStoragePath("kyc_documents/usr_999/req_abc1/gov_id.jpg", "usr_123"),
    false,
  );
  // Traversal attempt
  assert.equal(
    validateKycStoragePath("kyc_documents/usr_123/../usr_999/gov_id.jpg", "usr_123"),
    false,
  );
  // Wrong folder
  assert.equal(
    validateKycStoragePath("public/usr_123/req_abc1/gov_id.jpg", "usr_123"),
    false,
  );
});

test("computeFiveYearRetentionDate adds exactly 5 UTC years", () => {
  const base = new Date("2026-12-01T00:15:00.000Z");
  const ret = computeFiveYearRetentionDate(base);
  assert.equal(ret.toISOString(), "2031-12-01T00:15:00.000Z");
});

test("kycProvider manual-review hooks return manual_review placeholders cleanly", async () => {
  const provider = createKycProvider({ getFlwSecretKey: () => "mock" });
  const ninRes = await provider.verifyNin();
  const idRes = await provider.verifyGovernmentId();
  const livenessRes = await provider.verifyLiveness();

  assert.equal(ninRes.mode, "manual_review");
  assert.equal(ninRes.verified, false);
  assert.equal(idRes.mode, "manual_review");
  assert.equal(livenessRes.mode, "manual_review");
});
