import crypto from "node:crypto";

const TAKEOVER_WINDOW_MS = 60 * 60 * 1000;
const PASS_THROUGH_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;
const PASS_THROUGH_WITHDRAW_WINDOW_MS = 24 * 60 * 60 * 1000;

export function computeDeviceHash(installId, userAgent = "", pepper = "") {
  const cleanInstall = String(installId || "").trim();
  const cleanUa = String(userAgent || "").trim().slice(0, 200).toLowerCase();
  if (!cleanInstall) {
    throw new Error("installId is required to compute deviceHash.");
  }
  const key = String(pepper || "paywaka-device-telemetry-default");
  return crypto
    .createHmac("sha256", key)
    .update(`DEV:${cleanInstall}:${cleanUa}`)
    .digest("hex");
}

function toEpochMs(val) {
  if (!val) return 0;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (val instanceof Date) return val.getTime();
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function createMonitoringService({
  db,
  admin,
  logger = console,
  HttpsError,
  getKycPepper,
  hasAdminPermission,
  getLagosIsoWeekInfo,
  sendDigestEmailFn = null,
  resolveSafeAppOrigin = () => "https://paywakaapp.com",
}) {
  async function findRecentWithdrawalNameMismatch(uid) {
    try {
      const txSnap = await db
        .collection("users")
        .doc(uid)
        .collection("Transactions")
        .where("nameMatchesUser", "==", false)
        .limit(3)
        .get();

      if (txSnap.empty) return { found: false };
      const latest = txSnap.docs[0].data() || {};
      return {
        found: true,
        reference: latest.reference || txSnap.docs[0].id,
        resolvedAccountName: latest.resolvedAccountName || null,
      };
    } catch {
      return { found: false };
    }
  }

  /**
   * Writes a non-blocking review alert to `compliance_flags`.
   * STRICT ANTI-TIPPING-OFF RULE: NEVER notifies, pushes, or emails the user.
   */
  async function createComplianceFlag({
    uid,
    type,
    severity = "P1",
    details = {},
    dedupeKey = null,
    nameMatchesUser = null,
  } = {}) {
    const cleanUid = String(uid || "").trim();
    const cleanType = String(type || "").trim().toUpperCase();
    if (!cleanUid || !cleanType) {
      throw new Error("uid and type are required to create a compliance flag.");
    }

    if (dedupeKey) {
      const existingSnap = await db
        .collection("compliance_flags")
        .where("dedupeKey", "==", String(dedupeKey))
        .limit(5)
        .get();
      const openMatch = existingSnap.docs.find((d) => d.data()?.status === "open");
      if (openMatch) {
        return { flagId: openMatch.id, duplicate: true };
      }
    }

    let hasWithdrawalNameMismatch = nameMatchesUser === false;
    let mismatchContext = null;
    if (!hasWithdrawalNameMismatch && cleanType !== "SANCTIONS_MATCH") {
      const recentMismatch = await findRecentWithdrawalNameMismatch(cleanUid);
      if (recentMismatch.found) {
        hasWithdrawalNameMismatch = true;
        mismatchContext = recentMismatch;
      }
    }

    const userSnap = await db.collection("users").doc(cleanUid).get().catch(() => null);
    const userData = userSnap?.exists ? userSnap.data() || {} : {};
    const userDisplayName =
      `${userData.firstName || ""} ${userData.lastName || ""}`.trim() ||
      userData.userName ||
      cleanUid;

    const nowServer = admin.firestore.FieldValue.serverTimestamp();
    const nowIso = new Date().toISOString();
    const flagRef = db.collection("compliance_flags").doc();

    const enrichedDetails = {
      ...(details || {}),
      ...(hasWithdrawalNameMismatch ? { hasWithdrawalNameMismatch: true } : {}),
      ...(mismatchContext ? { recentNameMismatchRef: mismatchContext.reference } : {}),
    };

    await flagRef.set({
      flagId: flagRef.id,
      uid: cleanUid,
      userEmail: userData.userEmail || userData.email || "",
      userDisplayName,
      type: cleanType,
      severity,
      status: "open",
      hasWithdrawalNameMismatch,
      dedupeKey: dedupeKey || null,
      details: enrichedDetails,
      createdAt: nowServer,
      createdAtIso: nowIso,
      updatedAt: nowServer,
    });

    logger?.info?.(
      `[ComplianceFlag] Created ${severity} ${cleanType} flag=${flagRef.id} uid=${cleanUid} (no user notification sent)`,
    );

    return { flagId: flagRef.id, duplicate: false };
  }

  /**
   * Task 2.1 + LINKED_ACCOUNTS (shared device): hashes device installId + User-Agent,
   * stamps `lastNewDeviceLoginAt` on unseen devices, and flags when 3+ UIDs share a device.
   */
  async function recordAuthDeviceSessionCore({
    uid,
    installId,
    userAgent = "",
    isInitialSignup = false,
  } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) {
      throw new HttpsError("unauthenticated", "Authentication is required.");
    }
    const cleanInstall = String(installId || "").trim();
    if (cleanInstall.length < 8) {
      throw new HttpsError("invalid-argument", "Valid device installId is required.");
    }

    let pepper = "";
    try {
      pepper = typeof getKycPepper === "function" ? getKycPepper() : "";
    } catch {
      pepper = "paywaka-device-fallback";
    }

    const deviceHash = computeDeviceHash(cleanInstall, userAgent, pepper);
    const deviceRef = db.collection("device_registry").doc(deviceHash);
    const userRef = db.collection("users").doc(cleanUid);
    const nowMs = Date.now();
    const nowServer = admin.firestore.FieldValue.serverTimestamp();

    const outcome = await db.runTransaction(async (t) => {
      const [devSnap, uSnap] = await Promise.all([t.get(deviceRef), t.get(userRef)]);
      const devData = devSnap.exists ? devSnap.data() || {} : {};
      const uData = uSnap.exists ? uSnap.data() || {} : {};

      const existingUids = Array.isArray(devData.uids) ? devData.uids : [];
      const uidSet = new Set(existingUids);
      uidSet.add(cleanUid);
      const nextUids = Array.from(uidSet).slice(-50);

      t.set(
        deviceRef,
        {
          deviceHash,
          uids: nextUids,
          uidCount: uidSet.size,
          lastSeenUid: cleanUid,
          lastSeenAt: nowServer,
          lastSeenAtMs: nowMs,
          ...(devSnap.exists ? {} : { firstSeenAt: nowServer, firstSeenAtMs: nowMs }),
        },
        { merge: true },
      );

      const knownHashes = Array.isArray(uData.knownDeviceHashes) ? uData.knownDeviceHashes : [];
      const isNewDevice = !knownHashes.includes(deviceHash);
      const nextKnownHashes = isNewDevice
        ? [...knownHashes, deviceHash].slice(-20)
        : knownHashes;

      if (uSnap.exists) {
        t.set(
          userRef,
          {
            knownDeviceHashes: nextKnownHashes,
            lastDeviceSeenAt: nowServer,
            ...(isNewDevice && !isInitialSignup
              ? { lastNewDeviceLoginAt: nowServer, lastNewDeviceLoginAtMs: nowMs }
              : {}),
          },
          { merge: true },
        );
      }

      return {
        uidCount: uidSet.size,
        isNewDevice,
      };
    });

    let linkedFlagged = false;
    if (outcome.uidCount >= 3) {
      const res = await createComplianceFlag({
        uid: cleanUid,
        type: "LINKED_ACCOUNTS",
        severity: "P1",
        dedupeKey: `LINKED_DEVICE_${cleanUid}_${deviceHash.slice(0, 16)}`,
        details: {
          matchBasis: "shared_device",
          sharedUidCount: outcome.uidCount,
          deviceHashPrefix: deviceHash.slice(0, 12),
        },
      });
      linkedFlagged = Boolean(res?.flagId);
    }

    return {
      status: "recorded",
      deviceHashPrefix: deviceHash.slice(0, 12),
      isNewDevice: outcome.isNewDevice,
      sharedUidCount: outcome.uidCount,
      linkedFlagged,
    };
  }

  /**
   * Task 2.2 LINKED_ACCOUNTS on Tier 1 KYC completion (shared BVN idHash or normalized phone).
   */
  async function checkLinkedAccountsOnKycCore({
    uid,
    idHash = null,
    normalizedPhone = null,
  } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) return { flagged: false };

    const matchReasons = [];
    let matchedCount = 0;

    if (idHash) {
      const idSnap = await db
        .collection("private_kyc")
        .where("idHash", "==", String(idHash))
        .limit(10)
        .get();
      const otherIds = idSnap.docs.filter((d) => d.id !== cleanUid);
      if (otherIds.length > 0) {
        matchReasons.push("shared_kyc_id_hash");
        matchedCount += otherIds.length;
      }
    }

    if (normalizedPhone) {
      const phoneSnap = await db
        .collection("users")
        .where("userPhone", "==", String(normalizedPhone))
        .limit(10)
        .get();
      const otherPhones = phoneSnap.docs.filter((d) => d.id !== cleanUid);
      if (otherPhones.length > 0) {
        matchReasons.push("shared_phone");
        matchedCount += otherPhones.length;
      }
    }

    if (matchReasons.length === 0) {
      return { flagged: false };
    }

    const res = await createComplianceFlag({
      uid: cleanUid,
      type: "LINKED_ACCOUNTS",
      severity: "P1",
      dedupeKey: `LINKED_KYC_${cleanUid}_${matchReasons.join("_")}`,
      details: {
        matchBasis: matchReasons.join(", "),
        otherMatchedAccountsCount: matchedCount,
      },
    });

    return { flagged: true, flagId: res.flagId, matchReasons };
  }

  /**
   * Task 2.2 TAKEOVER_SIGNAL: flags outgoing withdrawal/P2P within 60 minutes of PIN reset
   * or new device login. Attaches `nameMatchesUser === false` as context ONLY (never standalone).
   */
  async function checkTakeoverSignalCore({
    uid,
    txType = "WITHDRAWAL",
    reference = "",
    amountNaira = 0,
    nameMatchesUser = null,
    userData = null,
    nowMs = Date.now(),
  } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) return { flagged: false };

    let uData = userData;
    if (!uData) {
      const snap = await db.collection("users").doc(cleanUid).get();
      uData = snap.exists ? snap.data() || {} : {};
    }

    const pinResetMs = Math.max(
      Number(uData.lastPinResetAtMs || 0),
      toEpochMs(uData.lastPinResetAt),
    );
    const newDeviceMs = Math.max(
      Number(uData.lastNewDeviceLoginAtMs || 0),
      toEpochMs(uData.lastNewDeviceLoginAt),
    );

    const recentPinReset = pinResetMs > 0 && nowMs - pinResetMs >= 0 && nowMs - pinResetMs <= TAKEOVER_WINDOW_MS;
    const recentNewDevice =
      newDeviceMs > 0 && nowMs - newDeviceMs >= 0 && nowMs - newDeviceMs <= TAKEOVER_WINDOW_MS;

    if (!recentPinReset && !recentNewDevice) {
      return { flagged: false };
    }

    const triggers = [];
    if (recentPinReset) triggers.push("within_60m_of_pin_reset");
    if (recentNewDevice) triggers.push("within_60m_of_new_device_login");

    const res = await createComplianceFlag({
      uid: cleanUid,
      type: "TAKEOVER_SIGNAL",
      severity: nameMatchesUser === false ? "P0" : "P1",
      dedupeKey: reference ? `TAKEOVER_${cleanUid}_${reference}` : null,
      nameMatchesUser,
      details: {
        txType,
        reference,
        amountNaira: Number(amountNaira || 0),
        triggers,
        hasWithdrawalNameMismatch: nameMatchesUser === false,
      },
    });

    return { flagged: true, flagId: res.flagId, triggers };
  }

  /**
   * Task 2.2 PASS_THROUGH daily scan: flags users with 3+ occurrences over the past 7 days
   * where >= 80% of a deposit was withdrawn within 24h AND < 2 completed bill purchases occurred.
   */
  async function runPassThroughMonitoringCore({ nowMs = Date.now() } = {}) {
    const cutoffMs = nowMs - PASS_THROUGH_LOOKBACK_MS;
    const cutoffIso = new Date(cutoffMs).toISOString();
    const { weekKey } = getLagosIsoWeekInfo(new Date(nowMs));

    const txSnap = await db
      .collection("Transactions")
      .where("created_at", ">=", cutoffIso)
      .get();

    const byUid = new Map();

    for (const d of txSnap.docs) {
      const tx = d.data() || {};
      const txUid = String(tx.senderUid || tx.uid || tx.userId || "").trim();
      if (!txUid) continue;

      const tsMs = Math.max(toEpochMs(tx.created_at), toEpochMs(tx.createdAt));
      if (tsMs && tsMs < cutoffMs) continue;

      const statusUpper = String(tx.status || "").toUpperCase();
      if (["FAILED", "CANCELLED", "REFUNDED", "FAILED_REFUNDED"].includes(statusUpper)) {
        continue;
      }

      const amount = Number(tx.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) continue;

      if (!byUid.has(txUid)) {
        byUid.set(txUid, { deposits: [], outflows: [], completedBills: 0 });
      }
      const bucket = byUid.get(txUid);

      const txTypeLower = String(tx.transactionType || "").toLowerCase();
      const catLower = String(tx.category || "").toLowerCase();
      const typeLower = String(tx.type || "").toLowerCase();

      const isDeposit =
        txTypeLower === "deposit" ||
        catLower === "wallet funding" ||
        (typeLower === "inflow" && !tx.isP2P);

      const isWithdrawalOrP2pOutflow =
        txTypeLower === "withdrawal" ||
        catLower === "withdrawal" ||
        (tx.isP2P === true && (typeLower === "outflow" || typeLower === "debit")) ||
        (typeLower === "outflow" && catLower !== "fee" && !tx.isProcessorFeeSlip);

      const isCompletedBill =
        !isDeposit &&
        !isWithdrawalOrP2pOutflow &&
        !tx.isProcessorFeeSlip &&
        catLower !== "fee" &&
        txTypeLower !== "cashback_transfer" &&
        ["SUCCESSFUL", "COMPLETED", "SUCCESS"].includes(statusUpper);

      if (isDeposit) {
        bucket.deposits.push({ id: d.id, tsMs, amount });
      } else if (isWithdrawalOrP2pOutflow) {
        bucket.outflows.push({ id: d.id, tsMs, amount, used: false });
      } else if (isCompletedBill) {
        bucket.completedBills += 1;
      }
    }

    const flaggedUids = [];
    for (const [uid, bucket] of byUid.entries()) {
      if (bucket.completedBills >= 2 || bucket.deposits.length < 3) {
        continue;
      }

      const depositsSorted = bucket.deposits.sort((a, b) => a.tsMs - b.tsMs);
      const outflowsSorted = bucket.outflows.sort((a, b) => a.tsMs - b.tsMs);

      let rapidCycles = 0;
      for (const dep of depositsSorted) {
        const threshold = dep.amount * 0.8;
        let windowOutflowSum = 0;
        const matchedOutflows = [];
        for (const out of outflowsSorted) {
          if (out.used) continue;
          const delta = out.tsMs - dep.tsMs;
          if (delta >= 0 && delta <= PASS_THROUGH_WITHDRAW_WINDOW_MS) {
            windowOutflowSum += out.amount;
            matchedOutflows.push(out);
            if (windowOutflowSum >= threshold) break;
          }
        }
        if (windowOutflowSum >= threshold) {
          rapidCycles += 1;
          matchedOutflows.forEach((o) => {
            o.used = true;
          });
        }
      }

      if (rapidCycles >= 3) {
        await createComplianceFlag({
          uid,
          type: "PASS_THROUGH",
          severity: "P1",
          dedupeKey: `PASS_THROUGH_${uid}_${weekKey}`,
          details: {
            rapidCyclesCount7d: rapidCycles,
            completedBillsCount7d: bucket.completedBills,
            windowDays: 7,
          },
        });
        flaggedUids.push(uid);
      }
    }

    return {
      scannedTransactions: txSnap.size,
      evaluatedUsers: byUid.size,
      flaggedCount: flaggedUids.length,
      flaggedUids,
    };
  }

  /**
   * Task 2.3 Weekly Compliance Digest Email (Monday 9:00 AM Africa/Lagos).
   */
  async function weeklyComplianceReviewDigestCore({ now = new Date() } = {}) {
    const { weekKey } = getLagosIsoWeekInfo(now);
    const [openFlagsSnap, pendingUpgradesSnap] = await Promise.all([
      db.collection("compliance_flags").where("status", "==", "open").get(),
      db.collection("kyc_upgrade_requests").where("status", "==", "pending_review").get(),
    ]);

    const groupCounts = {};
    for (const d of openFlagsSnap.docs) {
      const f = d.data() || {};
      const t = String(f.type || "UNKNOWN").toUpperCase();
      groupCounts[t] = (groupCounts[t] || 0) + 1;
    }

    const groupedByType = Object.entries(groupCounts)
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));

    const totalOpenFlags = openFlagsSnap.size;
    const pendingUpgradesCount = pendingUpgradesSnap.size;
    const dashboardUrl = `${resolveSafeAppOrigin()}/admin?tab=Compliance`;

    let emailSent = false;
    if (typeof sendDigestEmailFn === "function") {
      const sendRes = await sendDigestEmailFn({
        weekKey,
        totalOpenFlags,
        groupedByType,
        pendingUpgradesCount,
        dashboardUrl,
      }).catch((err) => {
        logger?.warn?.("[ComplianceDigest] Email delivery warning:", err?.message || err);
        return { sent: false };
      });
      emailSent = Boolean(sendRes?.sent);
    }

    return {
      ok: true,
      weekKey,
      totalOpenFlags,
      groupedByType,
      pendingUpgradesCount,
      dashboardUrl,
      emailSent,
    };
  }

  async function adminListComplianceFlagsCore({
    statusFilter = "open",
    typeFilter = "all",
    limitCount = 100,
  } = {}) {
    const cleanLimit = Math.min(250, Math.max(1, Number(limitCount || 100)));
    const cleanStatus = String(statusFilter || "open").trim().toLowerCase();
    const cleanType = String(typeFilter || "all").trim().toUpperCase();

    const snap = await db.collection("compliance_flags").limit(300).get();
    const allDocs = snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));

    const severityOrder = { P0: 0, P1: 1, P2: 2 };
    const filtered = allDocs
      .filter((f) => cleanStatus === "all" || String(f.status || "").toLowerCase() === cleanStatus)
      .filter((f) => cleanType === "ALL" || String(f.type || "").toUpperCase() === cleanType)
      .sort((a, b) => {
        const sDiff =
          (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9);
        if (sDiff !== 0) return sDiff;
        return String(b.createdAtIso || "").localeCompare(String(a.createdAtIso || ""));
      })
      .slice(0, cleanLimit);

    return {
      status: "success",
      flags: filtered,
      openCount: allDocs.filter((f) => f.status === "open").length,
    };
  }

  async function adminCloseComplianceFlagCore({
    adminUid,
    adminRole,
    flagId,
    note,
  } = {}) {
    if (!adminUid || !hasAdminPermission?.(adminRole, "compliance:manage")) {
      throw new HttpsError(
        "permission-denied",
        "Required permission 'compliance:manage' to close compliance flags.",
      );
    }

    const cleanFlagId = String(flagId || "").trim();
    const cleanNote = String(note || "").trim();
    if (!cleanFlagId) {
      throw new HttpsError("invalid-argument", "flagId is required.");
    }
    if (cleanNote.length < 3) {
      throw new HttpsError(
        "invalid-argument",
        "A closing review note (at least 3 characters) is required.",
      );
    }

    const flagRef = db.collection("compliance_flags").doc(cleanFlagId);
    const nowServer = admin.firestore.FieldValue.serverTimestamp();
    const nowIso = new Date().toISOString();

    await db.runTransaction(async (t) => {
      const snap = await t.get(flagRef);
      if (!snap.exists) {
        throw new HttpsError("not-found", "Compliance flag not found.");
      }
      const data = snap.data() || {};
      if (data.status === "closed") {
        throw new HttpsError("failed-precondition", "This compliance flag is already closed.");
      }

      t.update(flagRef, {
        status: "closed",
        closedBy: adminUid,
        closedByRole: adminRole || null,
        closeNote: cleanNote,
        closedAt: nowServer,
        closedAtIso: nowIso,
        updatedAt: nowServer,
      });

      const auditRef = db.collection("admin_audit_logs").doc();
      t.set(auditRef, {
        action: "COMPLIANCE_FLAG_CLOSED",
        adminUid,
        adminRole: adminRole || null,
        targetUid: data.uid || null,
        flagId: cleanFlagId,
        flagType: data.type || null,
        note: cleanNote,
        timestamp: nowServer,
        timestampIso: nowIso,
      });
    });

    return {
      status: "closed",
      flagId: cleanFlagId,
      closedAt: nowIso,
    };
  }

  return {
    createComplianceFlag,
    recordAuthDeviceSessionCore,
    checkLinkedAccountsOnKycCore,
    checkTakeoverSignalCore,
    runPassThroughMonitoringCore,
    weeklyComplianceReviewDigestCore,
    adminListComplianceFlagsCore,
    adminCloseComplianceFlagCore,
  };
}
