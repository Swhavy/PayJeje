import { computeKycIdHash } from "./kycService.js";
import { normalizeKycTier } from "./kycTiers.js";

/**
 * Normalizes a person/entity name for deterministic sanctions screening.
 */
export function normalizeSanctionsName(raw) {
  return String(raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeSanctionsName(raw) {
  return normalizeSanctionsName(raw)
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Normalizes YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DDTHH... dates into YYYY-MM-DD.
 */
export function normalizeSanctionsDob(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (m) {
    return `${m[1]}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[3])).padStart(2, "0")}`;
  }
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (m) {
    return `${m[3]}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  }
  return null;
}

function isNameMatch(userNames, entry) {
  const candidateNames = [
    entry?.normalizedName,
    ...(Array.isArray(entry?.normalizedAliases) ? entry.normalizedAliases : []),
  ]
    .map((n) => normalizeSanctionsName(n))
    .filter(Boolean);

  if (candidateNames.length === 0) return false;

  const fullUserNorm = normalizeSanctionsName(
    userNames.fullName ||
      [userNames.firstName, userNames.middleName, userNames.lastName]
        .filter(Boolean)
        .join(" "),
  );
  if (!fullUserNorm) return false;

  const firstLastNorm = normalizeSanctionsName(
    [userNames.firstName, userNames.lastName].filter(Boolean).join(" "),
  );
  const userTokens = tokenizeSanctionsName(firstLastNorm || fullUserNorm);
  if (userTokens.length < 2) return false;
  const userTokenSet = new Set(userTokens);

  for (const cand of candidateNames) {
    if (cand === fullUserNorm || (firstLastNorm && cand === firstLastNorm)) {
      return true;
    }
    const candTokens = new Set(tokenizeSanctionsName(cand));
    if (candTokens.size < 2) continue;

    let allUserTokensPresent = true;
    for (const ut of userTokenSet) {
      if (!candTokens.has(ut)) {
        allUserTokensPresent = false;
        break;
      }
    }
    if (allUserTokensPresent) return true;
  }

  return false;
}

/**
 * Matches a PayWaka user's name and optional DOB / HMAC DOB hash against a sanctions entry.
 * Supports both raw normalized DOB (during initial Tier 1 KYC verification) and keyed
 * HMAC `dobHash` (during quarterly background re-screens where raw DOB is not stored).
 */
export function matchUserAgainstSanctionsEntry(
  { fullName = "", firstName = "", middleName = "", lastName = "", dob = null, dobHash = null, pepper = "" } = {},
  entry = {},
) {
  if (!isNameMatch({ fullName, firstName, middleName, lastName }, entry)) {
    return { matched: false };
  }

  const entryDobs = (Array.isArray(entry?.dobs) ? entry.dobs : [])
    .map((d) => normalizeSanctionsDob(d))
    .filter(Boolean);

  const cleanUserDob = normalizeSanctionsDob(dob);
  let dobMatched = false;

  if (cleanUserDob && entryDobs.includes(cleanUserDob)) {
    dobMatched = true;
  } else if (dobHash && pepper && entryDobs.length > 0) {
    for (const entryDob of entryDobs) {
      if (computeKycIdHash("DOB", entryDob, pepper) === dobHash) {
        dobMatched = true;
        break;
      }
    }
  }

  if (dobMatched) {
    return {
      matched: true,
      matchType: "exact_name_and_dob",
      flagType: "SANCTIONS_MATCH",
      severity: "P0",
      shouldAutoLock: true,
    };
  }

  return {
    matched: true,
    matchType: "name_only",
    flagType: "SANCTIONS_POSSIBLE_MATCH",
    severity: "P1",
    shouldAutoLock: false,
  };
}

export function createSanctionsService({
  db,
  admin,
  logger = console,
  monitoringService,
  getKycPepper,
  sendSanctionsAlertEmailFn = null,
}) {
  async function loadSanctionsEntries() {
    const snap = await db.collection("sanctions_entries").get();
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
  }

  async function screenUserForSanctionsCore({
    uid,
    fullName = "",
    firstName = "",
    middleName = "",
    lastName = "",
    dob = null,
    dobHash = null,
    source = "tier1_kyc",
    entriesCache = null,
  } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) return { matched: false };

    const entries = Array.isArray(entriesCache) ? entriesCache : await loadSanctionsEntries();
    if (entries.length === 0) return { matched: false };

    let pepper = "";
    try {
      pepper = typeof getKycPepper === "function" ? getKycPepper() : "";
    } catch {
      pepper = "";
    }

    let bestMatch = null;
    let bestEntry = null;

    for (const entry of entries) {
      const res = matchUserAgainstSanctionsEntry(
        { fullName, firstName, middleName, lastName, dob, dobHash, pepper },
        entry,
      );
      if (!res.matched) continue;
      if (res.shouldAutoLock) {
        bestMatch = res;
        bestEntry = entry;
        break;
      }
      if (!bestMatch) {
        bestMatch = res;
        bestEntry = entry;
      }
    }

    if (!bestMatch || !bestEntry) {
      return { matched: false };
    }

    const dedupeKey = `${bestMatch.flagType}_${cleanUid}_${bestEntry.id}`;
    const flagRes = await monitoringService.createComplianceFlag({
      uid: cleanUid,
      type: bestMatch.flagType,
      severity: bestMatch.severity,
      dedupeKey,
      details: {
        matchType: bestMatch.matchType,
        screeningSource: source,
        listSource: bestEntry.listSource || "UN/NIGERIA",
        sanctionsEntryId: bestEntry.id,
        matchedEntryName: bestEntry.primaryName || bestEntry.normalizedName || "",
      },
    });

    if (bestMatch.shouldAutoLock) {
      const nowServer = admin.firestore.FieldValue.serverTimestamp();
      const nowIso = new Date().toISOString();

      await Promise.all([
        db.collection("users").doc(cleanUid).set(
          {
            withdrawalsLocked: true,
            sanctionsReviewRequired: true,
            restrictionsUpdatedAt: nowServer,
            restrictionReason: "Automated compliance sanctions match hold.",
            updatedAt: nowServer,
          },
          { merge: true },
        ),
        db.collection("admin_audit_logs").doc().set({
          action: "SANCTIONS_EXACT_MATCH_AUTO_LOCK",
          targetUid: cleanUid,
          flagId: flagRes.flagId,
          sanctionsEntryId: bestEntry.id,
          listSource: bestEntry.listSource || "UN/NIGERIA",
          screeningSource: source,
          timestamp: nowServer,
          timestampIso: nowIso,
        }),
      ]);

      // Notify Compliance Officer ONLY — NEVER notify or email the flagged user (anti-tipping-off)
      if (typeof sendSanctionsAlertEmailFn === "function") {
        await sendSanctionsAlertEmailFn({
          uid: cleanUid,
          matchType: bestMatch.matchType,
          listSource: bestEntry.listSource || "UN/NIGERIA",
          matchedEntryName: bestEntry.primaryName || bestEntry.normalizedName || "",
          flagId: flagRes.flagId,
        }).catch((err) => {
          logger?.warn?.(
            `[Sanctions] Compliance alert email failed for ${cleanUid}:`,
            err?.message || err,
          );
        });
      }
    }

    return {
      matched: true,
      matchType: bestMatch.matchType,
      flagType: bestMatch.flagType,
      flagId: flagRes.flagId,
      autoLocked: bestMatch.shouldAutoLock,
    };
  }

  async function runQuarterlySanctionsRescreenCore() {
    const entries = await loadSanctionsEntries();
    if (entries.length === 0) {
      return { scannedUsers: 0, exactMatches: 0, possibleMatches: 0, note: "No sanctions entries loaded." };
    }

    const usersSnap = await db.collection("users").where("kycTier", ">=", 1).get();
    let scannedUsers = 0;
    let exactMatches = 0;
    let possibleMatches = 0;

    for (const userDoc of usersSnap.docs) {
      const uData = userDoc.data() || {};
      const statusLower = String(uData.status || "").trim().toLowerCase();
      if (statusLower === "closed" || normalizeKycTier(uData.kycTier) < 1) {
        continue;
      }

      const privSnap = await db.collection("private_kyc").doc(userDoc.id).get();
      const priv = privSnap.exists ? privSnap.data() || {} : {};
      const firstName = priv.verifiedFirstName || uData.firstName || "";
      const middleName = priv.verifiedMiddleName || "";
      const lastName = priv.verifiedLastName || uData.lastName || "";
      const dobHash = priv.dobHash || null;

      scannedUsers += 1;
      const res = await screenUserForSanctionsCore({
        uid: userDoc.id,
        firstName,
        middleName,
        lastName,
        dobHash,
        source: "quarterly_rescreen",
        entriesCache: entries,
      });

      if (res.matched) {
        if (res.autoLocked) exactMatches += 1;
        else possibleMatches += 1;
      }
    }

    return {
      scannedUsers,
      exactMatches,
      possibleMatches,
    };
  }

  return {
    screenUserForSanctionsCore,
    runQuarterlySanctionsRescreenCore,
  };
}
