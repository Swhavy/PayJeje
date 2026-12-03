import { ADMIN_ROLES, normalizeAdminRole } from "../admin/rbac.js";

/**
 * Computes statutory 5-year Nigeria AML/CFT & NDPA 2023 record retention date.
 */
export function computeFiveYearRetentionDate(baseDate = new Date()) {
  const d = baseDate instanceof Date ? new Date(baseDate.getTime()) : new Date(baseDate);
  d.setUTCFullYear(d.getUTCFullYear() + 5);
  return d;
}

export function createAccountClosureService({
  db,
  admin,
  auth,
  logger = console,
  HttpsError,
  verifyUserPinCore = null,
  sendClosureEmailFn = null,
}) {
  async function requestAccountClosureCore({
    uid,
    payload = {},
    skipPinCheck = false,
  } = {}) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) {
      throw new HttpsError("unauthenticated", "Authentication is required.");
    }

    const confirmText = String(payload?.confirmText || "").trim().toUpperCase();
    if (confirmText !== "CLOSE" && confirmText !== "CLOSE MY ACCOUNT") {
      throw new HttpsError(
        "invalid-argument",
        'Please type "CLOSE" to confirm account closure.',
      );
    }

    const closureReason = String(payload?.reason || "User requested account closure")
      .trim()
      .slice(0, 300);

    const userRef = db.collection("users").doc(cleanUid);
    const preSnap = await userRef.get();
    if (!preSnap.exists) {
      throw new HttpsError("not-found", "User profile not found.");
    }
    const preData = preSnap.data() || {};

    if (String(preData.status || "").trim().toLowerCase() === "closed") {
      throw new HttpsError(
        "failed-precondition",
        "This PayWaka account has already been closed.",
        { code: "ALREADY_CLOSED" },
      );
    }

    if (preData.hasTransactionPin === true && !skipPinCheck && typeof verifyUserPinCore === "function") {
      await verifyUserPinCore(cleanUid, payload?.pin);
    }

    const nowDate = new Date();
    const closedAtIso = nowDate.toISOString();
    const retentionDate = computeFiveYearRetentionDate(nowDate);
    const retentionUntilIso = retentionDate.toISOString();
    const retentionTimestamp = admin.firestore.Timestamp.fromDate(retentionDate);

    // Prevent locking out the sole super_admin via accidental self-closure
    const preRole = normalizeAdminRole(
      preData.adminRole,
      preData.isAdmin === true || preData.role === "admin",
    );
    if (preRole === ADMIN_ROLES.SUPER_ADMIN) {
      const adminsSnap = await db
        .collection("users")
        .where("adminRole", "==", ADMIN_ROLES.SUPER_ADMIN)
        .limit(10)
        .get();
      const otherActiveAdmins = adminsSnap.docs.filter((d) => {
        if (d.id === cleanUid) return false;
        const st = String(d.data()?.status || "").trim().toLowerCase();
        return st !== "suspended" && st !== "closed";
      });
      if (otherActiveAdmins.length === 0) {
        throw new HttpsError(
          "failed-precondition",
          "Cannot close the last active Super Admin account.",
          { code: "LAST_SUPER_ADMIN" },
        );
      }
    }

    let userEmail = "";
    let displayName = "PayWaka Member";

    await db.runTransaction(async (t) => {
      const snap = await t.get(userRef);
      if (!snap.exists) {
        throw new HttpsError("not-found", "User profile not found.");
      }
      const data = snap.data() || {};
      if (String(data.status || "").trim().toLowerCase() === "closed") {
        throw new HttpsError(
          "failed-precondition",
          "This PayWaka account has already been closed.",
          { code: "ALREADY_CLOSED" },
        );
      }

      const walletKobo =
        data.walletBalanceKobo !== undefined && data.walletBalanceKobo !== null
          ? Number(data.walletBalanceKobo)
          : Math.round(Number(data.walletBalance || 0) * 100);
      const cashbackKobo =
        data.cashbackBalanceKobo !== undefined && data.cashbackBalanceKobo !== null
          ? Number(data.cashbackBalanceKobo)
          : Math.round(Number(data.cashbackBalance || 0) * 100);

      const walletNaira = Math.max(0, Number((walletKobo / 100).toFixed(2)));
      const cashbackNaira = Math.max(0, Number((cashbackKobo / 100).toFixed(2)));

      if (walletKobo > 0 || Number(data.walletBalance || 0) > 0 || cashbackKobo > 0 || Number(data.cashbackBalance || 0) > 0) {
        throw new HttpsError(
          "failed-precondition",
          `Withdraw or spend your remaining balance first before closing your account (Wallet: ₦${walletNaira.toLocaleString("en-NG")}, Cashback: ₦${cashbackNaira.toLocaleString("en-NG")}).`,
          {
            code: "NON_ZERO_BALANCE",
            walletBalanceNaira: walletNaira,
            cashbackBalanceNaira: cashbackNaira,
          },
        );
      }

      const nowServer = admin.firestore.FieldValue.serverTimestamp();
      t.update(userRef, {
        status: "Closed",
        withdrawalsLocked: true,
        closedAt: nowServer,
        closedAtIso,
        closureReason,
        retentionUntil: retentionTimestamp,
        retentionUntilIso,
        updatedAt: nowServer,
      });

      const auditRef = db.collection("admin_audit_logs").doc();
      t.set(auditRef, {
        action: "ACCOUNT_SOFT_CLOSED",
        actorUid: cleanUid,
        targetUid: cleanUid,
        closureReason,
        retentionUntilIso,
        timestamp: nowServer,
        timestampIso: closedAtIso,
      });

      userEmail = data.userEmail || data.email || "";
      displayName =
        `${data.firstName || ""} ${data.lastName || ""}`.trim() ||
        data.userName ||
        "PayWaka Member";
    });

    // Disable Firebase Auth user and revoke refresh tokens immediately
    if (auth) {
      await auth.updateUser(cleanUid, { disabled: true });
      if (typeof auth.revokeRefreshTokens === "function") {
        await auth.revokeRefreshTokens(cleanUid);
      }
    }

    logger?.info?.(
      `[AccountClosure] Soft-closed account uid=${cleanUid} with 5-year retention until ${retentionUntilIso}`,
    );

    if (sendClosureEmailFn && userEmail) {
      await sendClosureEmailFn({
        to: userEmail,
        displayName,
        email: userEmail,
        closedDateLabel: closedAtIso.slice(0, 10),
        retentionUntilLabel: retentionUntilIso.slice(0, 10),
      }).catch((err) => {
        logger?.warn?.(
          `[AccountClosure] Closure email skipped for ${cleanUid}:`,
          err?.message || err,
        );
      });
    }

    return {
      status: "closed",
      closedAt: closedAtIso,
      retentionUntil: retentionUntilIso,
    };
  }

  return {
    requestAccountClosureCore,
  };
}
