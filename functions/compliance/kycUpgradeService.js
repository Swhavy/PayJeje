import { computeKycIdHash } from "./kycService.js";
import { getKycTierSpec, normalizeKycTier } from "./kycTiers.js";

export const ALLOWED_GOV_ID_TYPES = Object.freeze([
  "NIN_SLIP",
  "DRIVERS_LICENSE",
  "INTERNATIONAL_PASSPORT",
  "VOTERS_CARD",
]);

/**
 * Validates that a Cloud Storage object path belongs strictly to the submitting UID
 * under `kyc_documents/{uid}/{requestId}/{fileName}` with no path traversal.
 */
export function validateKycStoragePath(rawPath, uid) {
  const cleanPath = String(rawPath || "").trim();
  const cleanUid = String(uid || "").trim();
  if (!cleanPath || !cleanUid || cleanPath.includes("..")) {
    return false;
  }
  const escapedUid = cleanUid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `^kyc_documents/${escapedUid}/[A-Za-z0-9_-]{4,80}/[A-Za-z0-9._-]{3,120}$`,
  );
  return pattern.test(cleanPath);
}

/**
 * Isolated PSA tier sync placeholder pending Flutterwave Support confirmation on
 * the production PSA tier upgrade endpoint (`PUT /v3/virtual-account-numbers/:order_ref`
 * vs Compliance submission). Never guesses an unverified API endpoint.
 */
export async function syncPsaTierWithFlutterwave({
  db,
  admin,
  logger = console,
  requestId,
  uid,
  targetTier,
  accountReference = "",
}) {
  const cleanRequestId = String(requestId || "").trim();
  const hasAccountRef = Boolean(String(accountReference || "").trim());

  logger?.info?.(
    `[KYCUpgrade] syncPsaTierWithFlutterwave queued as pending_flutterwave_sync (requestId=${cleanRequestId}, uid=${uid}, targetTier=${targetTier}, psaPresent=${hasAccountRef})`,
  );

  if (cleanRequestId && db) {
    await db
      .collection("kyc_upgrade_requests")
      .doc(cleanRequestId)
      .set(
        {
          flutterwaveSyncStatus: "pending_flutterwave_sync",
          flutterwaveSyncAttemptedAt: admin.firestore.FieldValue.serverTimestamp(),
          flutterwaveSyncNote: hasAccountRef
            ? "Approved internally; awaiting Flutterwave Compliance/PSA tier sync confirmation."
            : "Approved internally; user PSA account reference missing.",
        },
        { merge: true },
      );
  }

  return {
    status: "pending_flutterwave_sync",
    requestId: cleanRequestId,
    uid,
    targetTier,
  };
}

export function createKycUpgradeService({
  db,
  admin,
  logger = console,
  HttpsError,
  kycProvider = null,
  getKycPepper,
  hasAdminPermission,
  sendUpgradeEmailFn = null,
  notifyUserSafe = null,
  featureFlagsService = null,
}) {
  function formatTierLimitsSummary(tier) {
    const spec = getKycTierSpec(tier);
    const single = `₦${Number(spec.singleLimitNaira || 0).toLocaleString("en-NG")} single`;
    const daily = `₦${Number(spec.dailyLimitNaira || 0).toLocaleString("en-NG")} daily`;
    const maxBal =
      spec.maxBalanceNaira === null
        ? "No hard balance cap"
        : `₦${Number(spec.maxBalanceNaira).toLocaleString("en-NG")} max balance`;
    return `${single} · ${daily} · ${maxBal}`;
  }

  async function submitKycUpgradeRequestCore({ uid, payload = {} } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) {
      throw new HttpsError("unauthenticated", "Authentication is required.");
    }
    if (featureFlagsService) {
      await featureFlagsService.assertWalletEnabled("kyc_upgrade");
    }

    const targetTier = Number(payload?.targetTier);
    if (targetTier !== 2 && targetTier !== 3) {
      throw new HttpsError(
        "invalid-argument",
        "Target KYC tier must be Tier 2 or Tier 3.",
      );
    }

    const [userSnap, kycSnap, existingPendingSnap] = await Promise.all([
      db.collection("users").doc(cleanUid).get(),
      db.collection("private_kyc").doc(cleanUid).get(),
      db
        .collection("kyc_upgrade_requests")
        .where("uid", "==", cleanUid)
        .where("status", "==", "pending_review")
        .limit(1)
        .get(),
    ]);

    if (!userSnap.exists) {
      throw new HttpsError("not-found", "User profile not found.");
    }

    const userData = userSnap.data() || {};
    const statusLower = String(userData.status || "").trim().toLowerCase();
    if (statusLower === "suspended" || statusLower === "closed") {
      throw new HttpsError(
        "permission-denied",
        "Your account is not active and cannot submit a KYC upgrade request.",
      );
    }

    const currentTier = normalizeKycTier(userData.kycTier);
    const privateKyc = kycSnap.exists ? kycSnap.data() || {} : {};

    if (currentTier < 1 || privateKyc.tier1Verified !== true) {
      throw new HttpsError(
        "failed-precondition",
        "Complete Tier 1 BVN verification before requesting a Tier 2 or Tier 3 upgrade.",
        { code: "TIER_1_REQUIRED" },
      );
    }

    if (targetTier <= currentTier) {
      throw new HttpsError(
        "failed-precondition",
        `Your account is already at Tier ${currentTier}.`,
        { code: "ALREADY_AT_OR_ABOVE_TIER" },
      );
    }

    if (!existingPendingSnap.empty) {
      throw new HttpsError(
        "already-exists",
        "You already have a KYC upgrade request awaiting compliance review.",
        { code: "UPGRADE_ALREADY_PENDING" },
      );
    }

    const cleanNin = String(payload?.nin || "").replace(/\D/g, "");
    const hasExistingNinHash = Boolean(privateKyc.ninHash);
    if (!cleanNin && !(currentTier >= 2 && hasExistingNinHash)) {
      throw new HttpsError(
        "invalid-argument",
        "Please enter your valid 11-digit NIN.",
      );
    }
    if (cleanNin && !/^\d{11}$/.test(cleanNin)) {
      throw new HttpsError(
        "invalid-argument",
        "NIN must be exactly 11 digits.",
      );
    }

    const cleanGovIdType = String(payload?.govIdType || "").trim().toUpperCase();
    if (!ALLOWED_GOV_ID_TYPES.includes(cleanGovIdType)) {
      throw new HttpsError(
        "invalid-argument",
        "Please choose a supported Government ID type.",
      );
    }

    const cleanAddress = String(payload?.residentialAddress || "").trim();
    if (cleanAddress.length < 8 || cleanAddress.length > 300) {
      throw new HttpsError(
        "invalid-argument",
        "Please enter your full residential address (at least 8 characters).",
      );
    }

    const govIdPath = String(payload?.govIdPath || "").trim();
    const proofOfAddressPath = String(payload?.proofOfAddressPath || "").trim();
    const utilityBillPath = String(payload?.utilityBillPath || "").trim();
    const selfieLivenessPath = String(payload?.selfieLivenessPath || "").trim();

    if (
      !validateKycStoragePath(govIdPath, cleanUid) ||
      !validateKycStoragePath(proofOfAddressPath, cleanUid)
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Valid Government ID and proof of address uploads are required.",
      );
    }

    if (targetTier === 3) {
      if (
        !validateKycStoragePath(utilityBillPath, cleanUid) ||
        !validateKycStoragePath(selfieLivenessPath, cleanUid)
      ) {
        throw new HttpsError(
          "invalid-argument",
          "Tier 3 upgrades require a recent utility bill and a selfie/video holding your ID.",
        );
      }
    }

    // Call pluggable provider stubs cleanly so automated providers can drop in later
    const [ninCheck, idCheck, livenessCheck] = await Promise.all([
      kycProvider?.verifyNin
        ? kycProvider.verifyNin({ uid: cleanUid })
        : Promise.resolve({ mode: "manual_review", verified: false }),
      kycProvider?.verifyGovernmentId
        ? kycProvider.verifyGovernmentId({ uid: cleanUid })
        : Promise.resolve({ mode: "manual_review", verified: false }),
      targetTier === 3 && kycProvider?.verifyLiveness
        ? kycProvider.verifyLiveness({ uid: cleanUid })
        : Promise.resolve({ mode: "manual_review", verified: false }),
    ]);

    const verificationMode =
      ninCheck?.mode === "automated" &&
      idCheck?.mode === "automated" &&
      (targetTier < 3 || livenessCheck?.mode === "automated")
        ? "automated"
        : "manual_review";

    // Hash and mask NIN in private_kyc only (NEVER store raw NIN anywhere in Firestore or logs)
    let resolvedNinHash = privateKyc.ninHash || null;
    let resolvedNinLast4 = privateKyc.ninMaskedLast4 || null;
    if (cleanNin) {
      const pepper = getKycPepper();
      resolvedNinHash = computeKycIdHash("NIN", cleanNin, pepper);
      resolvedNinLast4 = `***${cleanNin.slice(-4)}`;
    }

    let duplicateNinDetected = false;
    if (resolvedNinHash) {
      const dupSnap = await db
        .collection("private_kyc")
        .where("ninHash", "==", resolvedNinHash)
        .limit(5)
        .get();
      duplicateNinDetected = dupSnap.docs.some((d) => d.id !== cleanUid);
    }

    const reqRef = payload?.requestId && /^[A-Za-z0-9_-]{4,80}$/.test(String(payload.requestId))
      ? db.collection("kyc_upgrade_requests").doc(String(payload.requestId))
      : db.collection("kyc_upgrade_requests").doc();

    const userFullName =
      `${privateKyc.verifiedFirstName || userData.firstName || ""} ${privateKyc.verifiedLastName || userData.lastName || ""}`.trim() ||
      userData.userName ||
      "PayWaka User";

    const documents = {
      govIdPath,
      proofOfAddressPath,
      ...(targetTier === 3 ? { utilityBillPath, selfieLivenessPath } : {}),
    };

    const requestPayload = {
      requestId: reqRef.id,
      uid: cleanUid,
      userEmail: userData.userEmail || userData.email || "",
      userDisplayName: userFullName,
      currentTier,
      targetTier,
      status: "pending_review",
      verificationMode,
      govIdType: cleanGovIdType,
      ninMaskedLast4: resolvedNinLast4,
      ninHashPresent: Boolean(resolvedNinHash),
      duplicateNinDetected,
      documents,
      flutterwaveSyncStatus: "not_started",
      submittedAt: admin.firestore.FieldValue.serverTimestamp(),
      submittedAtIso: new Date().toISOString(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    await db.runTransaction(async (t) => {
      const latestReqSnap = await t.get(reqRef);
      if (latestReqSnap.exists) {
        throw new HttpsError("already-exists", "Upgrade request ID already exists.");
      }

      t.set(
        db.collection("private_kyc").doc(cleanUid),
        {
          ...(resolvedNinHash ? { ninHash: resolvedNinHash } : {}),
          ...(resolvedNinLast4 ? { ninMaskedLast4: resolvedNinLast4 } : {}),
          govIdType: cleanGovIdType,
          residentialAddress: cleanAddress,
          ninVerified: false,
          latestUpgradeRequestId: reqRef.id,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      t.set(reqRef, requestPayload);

      t.update(db.collection("users").doc(cleanUid), {
        latestKycUpgradeRequestId: reqRef.id,
        latestKycUpgradeStatus: "pending_review",
        latestKycUpgradeTargetTier: targetTier,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    logger?.info?.(
      `[KYCUpgrade] Submitted request ${reqRef.id} for uid=${cleanUid} (${currentTier} -> ${targetTier}, ninLast4=${resolvedNinLast4 || "none"})`,
    );

    return {
      status: "pending_review",
      requestId: reqRef.id,
      targetTier,
      verificationMode,
    };
  }

  async function getMyKycUpgradeStatusCore({ uid } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) {
      throw new HttpsError("unauthenticated", "Authentication is required.");
    }
    if (featureFlagsService) {
      await featureFlagsService.assertWalletEnabled("kyc_upgrade");
    }

    const snap = await db
      .collection("kyc_upgrade_requests")
      .where("uid", "==", cleanUid)
      .limit(10)
      .get();

    const requests = snap.docs
      .map((d) => {
        const data = d.data() || {};
        return {
          requestId: d.id,
          currentTier: normalizeKycTier(data.currentTier),
          targetTier: Number(data.targetTier || 2),
          status: String(data.status || "pending_review"),
          govIdType: data.govIdType || null,
          ninMaskedLast4: data.ninMaskedLast4 || null,
          reviewNote: data.reviewNote || null,
          flutterwaveSyncStatus: data.flutterwaveSyncStatus || null,
          submittedAtIso: data.submittedAtIso || null,
          reviewedAtIso: data.reviewedAtIso || null,
        };
      })
      .sort((a, b) =>
        String(b.submittedAtIso || "").localeCompare(String(a.submittedAtIso || "")),
      );

    return {
      status: "success",
      requests,
      latestRequest: requests[0] || null,
    };
  }

  async function adminListKycUpgradeRequestsCore({ statusFilter = "all", limitCount = 50 } = {}) {
    const cleanLimit = Math.min(200, Math.max(1, Number(limitCount || 50)));
    const cleanFilter = String(statusFilter || "all").trim().toLowerCase();

    const snap = await db.collection("kyc_upgrade_requests").limit(250).get();
    const all = snap.docs
      .map((d) => {
        const data = d.data() || {};
        return {
          requestId: d.id,
          uid: data.uid,
          userEmail: data.userEmail || "",
          userDisplayName: data.userDisplayName || "",
          currentTier: normalizeKycTier(data.currentTier),
          targetTier: Number(data.targetTier || 2),
          status: String(data.status || "pending_review"),
          verificationMode: data.verificationMode || "manual_review",
          govIdType: data.govIdType || "",
          ninMaskedLast4: data.ninMaskedLast4 || "",
          duplicateNinDetected: Boolean(data.duplicateNinDetected),
          documents: data.documents || {},
          flutterwaveSyncStatus: data.flutterwaveSyncStatus || "not_started",
          reviewNote: data.reviewNote || "",
          reviewedBy: data.reviewedBy || null,
          submittedAtIso: data.submittedAtIso || "",
          reviewedAtIso: data.reviewedAtIso || "",
        };
      })
      .filter((item) => cleanFilter === "all" || item.status.toLowerCase() === cleanFilter)
      .sort((a, b) =>
        String(b.submittedAtIso || "").localeCompare(String(a.submittedAtIso || "")),
      )
      .slice(0, cleanLimit);

    return {
      status: "success",
      requests: all,
      pendingCount: snap.docs.filter((d) => d.data()?.status === "pending_review").length,
    };
  }

  async function adminReviewKycUpgradeCore({
    adminUid,
    adminRole,
    requestId,
    decision,
    note,
  } = {}) {
    if (!adminUid || !hasAdminPermission?.(adminRole, "compliance:manage")) {
      throw new HttpsError(
        "permission-denied",
        "Required permission 'compliance:manage' to review KYC upgrades.",
      );
    }

    const cleanRequestId = String(requestId || "").trim();
    const cleanDecision = String(decision || "").trim().toLowerCase();
    const cleanNote = String(note || "").trim();

    if (!cleanRequestId) {
      throw new HttpsError("invalid-argument", "Upgrade request ID is required.");
    }
    if (cleanDecision !== "approve" && cleanDecision !== "reject") {
      throw new HttpsError("invalid-argument", "Decision must be 'approve' or 'reject'.");
    }
    if (cleanNote.length < 3) {
      throw new HttpsError(
        "invalid-argument",
        "A compliance review note (at least 3 characters) is required.",
      );
    }

    const approved = cleanDecision === "approve";
    const reqRef = db.collection("kyc_upgrade_requests").doc(cleanRequestId);

    let reviewContext = null;

    await db.runTransaction(async (t) => {
      const reqSnap = await t.get(reqRef);
      if (!reqSnap.exists) {
        throw new HttpsError("not-found", "KYC upgrade request not found.");
      }

      const reqData = reqSnap.data() || {};
      if (reqData.status !== "pending_review") {
        throw new HttpsError(
          "failed-precondition",
          `This request has already been reviewed (${reqData.status}).`,
        );
      }

      const targetUid = String(reqData.uid || "").trim();
      const targetTier = Number(reqData.targetTier || 2);
      const userRef = db.collection("users").doc(targetUid);
      const privateKycRef = db.collection("private_kyc").doc(targetUid);

      const userSnap = await t.get(userRef);
      if (!userSnap.exists) {
        throw new HttpsError("not-found", "Target user profile not found.");
      }
      const userData = userSnap.data() || {};
      const nowServer = admin.firestore.FieldValue.serverTimestamp();
      const nowIso = new Date().toISOString();

      if (approved) {
        const nextTier = Math.max(normalizeKycTier(userData.kycTier), targetTier);
        t.update(userRef, {
          kycTier: nextTier,
          kycStatus: "verified",
          kycUpgradedAt: nowServer,
          latestKycUpgradeStatus: "approved",
          latestKycUpgradeTargetTier: nextTier,
          latestKycUpgradeNote: cleanNote,
          updatedAt: nowServer,
        });

        t.set(
          privateKycRef,
          {
            ninVerified: true,
            ...(nextTier >= 2 ? { tier2Verified: true, tier2VerifiedAt: nowServer } : {}),
            ...(nextTier >= 3 ? { tier3Verified: true, tier3VerifiedAt: nowServer } : {}),
            updatedAt: nowServer,
          },
          { merge: true },
        );

        t.update(reqRef, {
          status: "approved",
          reviewedBy: adminUid,
          reviewedByRole: adminRole || null,
          reviewNote: cleanNote,
          reviewedAt: nowServer,
          reviewedAtIso: nowIso,
          flutterwaveSyncStatus: "pending_flutterwave_sync",
          updatedAt: nowServer,
        });

        reviewContext = {
          targetUid,
          targetTier: nextTier,
          accountReference: userData.accountReference || userData.account_reference || "",
          userEmail: userData.userEmail || reqData.userEmail || "",
          displayName:
            `${userData.firstName || ""} ${userData.lastName || ""}`.trim() ||
            reqData.userDisplayName ||
            "PayWaka Member",
        };
      } else {
        t.update(userRef, {
          latestKycUpgradeStatus: "rejected",
          latestKycUpgradeNote: cleanNote,
          updatedAt: nowServer,
        });

        t.update(reqRef, {
          status: "rejected",
          reviewedBy: adminUid,
          reviewedByRole: adminRole || null,
          reviewNote: cleanNote,
          reviewedAt: nowServer,
          reviewedAtIso: nowIso,
          updatedAt: nowServer,
        });

        reviewContext = {
          targetUid,
          targetTier,
          accountReference: "",
          userEmail: userData.userEmail || reqData.userEmail || "",
          displayName:
            `${userData.firstName || ""} ${userData.lastName || ""}`.trim() ||
            reqData.userDisplayName ||
            "PayWaka Member",
        };
      }

      const auditRef = db.collection("admin_audit_logs").doc();
      t.set(auditRef, {
        action: approved ? "KYC_UPGRADE_APPROVED" : "KYC_UPGRADE_REJECTED",
        adminUid,
        adminRole: adminRole || null,
        targetUid,
        requestId: cleanRequestId,
        targetTier,
        note: cleanNote,
        timestamp: nowServer,
        timestampIso: nowIso,
      });
    });

    let flutterwaveSyncResult = null;
    if (approved && reviewContext) {
      flutterwaveSyncResult = await syncPsaTierWithFlutterwave({
        db,
        admin,
        logger,
        requestId: cleanRequestId,
        uid: reviewContext.targetUid,
        targetTier: reviewContext.targetTier,
        accountReference: reviewContext.accountReference,
      });
    }

    const tierLabel = `Tier ${reviewContext.targetTier}`;
    const limitsSummary = approved ? formatTierLimitsSummary(reviewContext.targetTier) : "";

    if (sendUpgradeEmailFn && reviewContext?.userEmail) {
      await sendUpgradeEmailFn({
        to: reviewContext.userEmail,
        displayName: reviewContext.displayName,
        approved,
        targetTierLabel: tierLabel,
        reviewNote: cleanNote,
        limitsSummary,
      }).catch((err) => {
        logger?.warn?.(
          `[KYCUpgrade] Decision email failed for ${reviewContext.targetUid}:`,
          err?.message || err,
        );
      });
    }

    if (notifyUserSafe && reviewContext?.targetUid) {
      await notifyUserSafe({
        uid: reviewContext.targetUid,
        title: approved ? `Upgraded to ${tierLabel}` : `${tierLabel} Upgrade Declined`,
        body: approved
          ? `Your ${tierLabel} upgrade is approved (${limitsSummary}).`
          : `Your ${tierLabel} upgrade could not be approved: ${cleanNote}`,
        link: approved ? "/wallet" : "/auth/upgrade-kyc",
        category: "kyc",
        type: approved ? "success" : "warning",
      }).catch(() => {});
    }

    return {
      status: approved ? "approved" : "rejected",
      requestId: cleanRequestId,
      targetUid: reviewContext.targetUid,
      targetTier: reviewContext.targetTier,
      flutterwaveSyncStatus: flutterwaveSyncResult?.status || null,
    };
  }

  return {
    submitKycUpgradeRequestCore,
    getMyKycUpgradeStatusCore,
    adminListKycUpgradeRequestsCore,
    adminReviewKycUpgradeCore,
  };
}
