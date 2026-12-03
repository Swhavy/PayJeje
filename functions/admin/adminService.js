import admin from "firebase-admin";
import {
  ADMIN_ROLES,
  ADMIN_ROLE_IDS,
  hasAdminPermission,
  normalizeAdminRole,
} from "./rbac.js";
import { getKycTierLabel, normalizeKycTier } from "../compliance/kycTiers.js";

function toIsoSafe(val) {
  if (!val) return null;
  if (typeof val.toDate === "function") {
    return val.toDate().toISOString();
  }
  if (typeof val === "string" || typeof val === "number") {
    const dt = new Date(val);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  return null;
}

export function createAdminService({
  db,
  auth = null,
  HttpsError,
  getResendClient = null,
  getResendFromAddress = null,
  getPaywakaLogoAttachment = null,
  logger = console,
}) {
  async function writeAudit({ adminUid, adminRole = "Admin", category = "Admin", action, event, targetUid = null, details = {} }) {
    const now = admin.firestore.FieldValue.serverTimestamp();
    const isoNow = new Date().toISOString();
    await db
      .collection("admin_audit_logs")
      .add({
        actor: adminUid,
        role: adminRole || "Admin",
        category,
        action: action || category,
        event,
        targetUid,
        details,
        createdAt: now,
        created_at: isoNow,
      })
      .catch((err) => logger?.warn?.("[AdminService] Audit log write warning:", err?.message || err));
  }

  async function countActiveSuperAdmins() {
    const [flagSnap, roleSnap] = await Promise.all([
      db.collection("users").where("isAdmin", "==", true).get(),
      db.collection("users").where("role", "==", "admin").get(),
    ]);
    const merged = new Map();
    [...flagSnap.docs, ...roleSnap.docs].forEach((d) => merged.set(d.id, d.data() || {}));

    let count = 0;
    for (const u of merged.values()) {
      if (String(u.status || "").toLowerCase() === "suspended") continue;
      const effectiveRole = normalizeAdminRole(u.adminRole, u.isAdmin === true || u.role === "admin");
      if (effectiveRole === ADMIN_ROLES.SUPER_ADMIN) count++;
    }
    return count;
  }

  async function adminGetUserDetailCore({ targetUid }) {
    const uid = String(targetUid || "").trim();
    if (!uid) throw new HttpsError("invalid-argument", "targetUid is required.");

    const userRef = db.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      throw new HttpsError("not-found", "User account not found.");
    }

    const u = userSnap.data() || {};
    const [txSnap, cbSnap, ptsSnap, dispSnap] = await Promise.all([
      userRef.collection("Transactions").orderBy("createdAt", "desc").limit(20).get().catch(async () =>
        await userRef.collection("Transactions").limit(20).get().catch(() => ({ docs: [] })),
      ),
      userRef.collection("cashback_ledger").orderBy("createdAt", "desc").limit(15).get().catch(() => ({ docs: [] })),
      userRef.collection("points").orderBy("createdAt", "desc").limit(15).get().catch(() => ({ docs: [] })),
      db.collection("disputes").where("uid", "==", uid).limit(10).get().catch(() => ({ docs: [] })),
    ]);

    const fullName =
      `${u.firstName || ""} ${u.lastName || ""}`.trim() ||
      u.fullName ||
      u.userName ||
      u.email ||
      u.userEmail ||
      "PayWaka User";

    const adminRole =
      u.isAdmin === true || u.role === "admin"
        ? normalizeAdminRole(u.adminRole, true)
        : null;

    return {
      status: "success",
      user: {
        id: userSnap.id,
        name: fullName,
        email: u.email || u.userEmail || "—",
        phone: u.phoneNumber || u.userPhone || u.phone || "—",
        avatarUrl: u.userPhoto || u.DP || u.photoURL || null,
        role: adminRole ? "Admin" : u.vendorId ? "Merchant" : "Customer",
        isAdmin: Boolean(adminRole),
        adminRole,
        kycTier: getKycTierLabel(u.kycTier),
        kycTierNumber: normalizeKycTier(u.kycTier),
        walletBalance: Number(u.walletBalance || 0),
        cashbackBalance: Number(u.cashbackBalance || 0),
        points: Number(u.points || 0),
        streak: Number(u.streak || 0),
        referralsCount: Number(u.refferalsCount || u.referralsCount || 0),
        accountNumber: u.accountNumber || "—",
        bankName: u.bankName || null,
        status: u.status || "Active",
        withdrawalsLocked: Boolean(u.withdrawalsLocked),
        withdrawalsLockedReason: u.withdrawalsLockedReason || null,
        twoFactorEnabled: Boolean(u.twoFactorEnabled || u.twoFactor),
        joined: toIsoSafe(u.createdAt || u.created_at) || "—",
        lastLoginIso: toIsoSafe(u.lastLogin),
      },
      recentTransactions: txSnap.docs.map((d) => {
        const t = d.data() || {};
        return {
          id: d.id,
          reference: t.tx_ref || t.reference || d.id,
          category: t.category || t.billType || "Transaction",
          amount: Number(t.amount || 0),
          status: t.status || "UNKNOWN",
          createdAtIso: toIsoSafe(t.createdAt || t.created_at),
        };
      }),
      recentCashbackLedger: cbSnap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        createdAtIso: toIsoSafe(d.data()?.createdAt || d.data()?.created_at),
      })),
      recentPointsLedger: ptsSnap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        createdAtIso: toIsoSafe(d.data()?.createdAt || d.data()?.created_at),
      })),
      recentDisputes: dispSnap.docs.map((d) => {
        const dd = d.data() || {};
        return {
          id: d.id,
          category: dd.category || "unclassified",
          status: dd.status || "open",
          priority: dd.priority || "P2",
          amountNaira: Number(dd.amountNaira || 0),
          createdAtIso: toIsoSafe(dd.createdAt),
        };
      }),
    };
  }

  async function adminSetUserRestrictionsCore({ adminUid, adminRole = ADMIN_ROLES.SUPER_ADMIN, data = {} }) {
    const targetUid = String(data.targetUid || "").trim();
    const action = String(data.action || "").trim();
    const reason = String(data.reason || "").trim().slice(0, 300);

    if (!targetUid) throw new HttpsError("invalid-argument", "targetUid is required.");
    if (!["lock_withdrawals", "unlock_withdrawals", "suspend", "reactivate"].includes(action)) {
      throw new HttpsError("invalid-argument", "Invalid restriction action.");
    }
    if (reason.length < 3) {
      throw new HttpsError("invalid-argument", "Please provide a short reason (at least 3 characters).");
    }

    const requiredPerm = action.includes("withdrawals") ? "user:freeze" : "user:suspend";
    if (!hasAdminPermission(adminRole, requiredPerm)) {
      throw new HttpsError("permission-denied", `Role "${adminRole}" cannot perform "${action}".`);
    }
    if (targetUid === adminUid) {
      throw new HttpsError("failed-precondition", "You cannot lock or suspend your own admin account.");
    }

    const userRef = db.collection("users").doc(targetUid);
    const snap = await userRef.get();
    if (!snap.exists) {
      throw new HttpsError("not-found", "Target user does not exist.");
    }
    const u = snap.data() || {};
    const targetAdminRole =
      u.isAdmin === true || u.role === "admin"
        ? normalizeAdminRole(u.adminRole, true)
        : null;

    if (action === "suspend" && targetAdminRole === ADMIN_ROLES.SUPER_ADMIN) {
      const superAdminCount = await countActiveSuperAdmins();
      if (superAdminCount <= 1) {
        throw new HttpsError(
          "failed-precondition",
          "Cannot suspend the last active Super Admin on PayWaka.",
        );
      }
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    const patch = { updatedAt: now };

    if (action === "lock_withdrawals") {
      patch.withdrawalsLocked = true;
      patch.withdrawalsLockedReason = reason;
      patch.withdrawalsLockedBy = adminUid;
      patch.withdrawalsLockedAt = now;
    } else if (action === "unlock_withdrawals") {
      patch.withdrawalsLocked = false;
      patch.withdrawalsLockedReason = null;
      patch.withdrawalsUnlockedBy = adminUid;
      patch.withdrawalsUnlockedAt = now;
    } else if (action === "suspend") {
      patch.status = "Suspended";
      patch.suspendedReason = reason;
      patch.suspendedBy = adminUid;
      patch.suspendedAt = now;
    } else if (action === "reactivate") {
      patch.status = "Active";
      patch.suspendedReason = null;
      patch.reactivatedBy = adminUid;
      patch.reactivatedAt = now;
    }

    await userRef.set(patch, { merge: true });

    if ((action === "suspend" || action === "reactivate") && auth) {
      const disabled = action === "suspend";
      await auth.updateUser(targetUid, { disabled }).catch((err) => {
        if (err?.code !== "auth/user-not-found") {
          logger?.warn?.("[AdminService] auth.updateUser warning:", err?.message || err);
        }
      });
      if (disabled && typeof auth.revokeRefreshTokens === "function") {
        await auth.revokeRefreshTokens(targetUid).catch(() => { });
      }
    }

    await writeAudit({
      adminUid,
      adminRole,
      category: "Compliance",
      action: `ADMIN_${action.toUpperCase()}`,
      event: `${action.replace(/_/g, " ")} for ${u.userEmail || u.email || targetUid}: ${reason}`,
      targetUid,
      details: { action, reason },
    });

    return {
      status: "success",
      targetUid,
      action,
      accountStatus: patch.status || u.status || "Active",
      withdrawalsLocked:
        patch.withdrawalsLocked !== undefined ? patch.withdrawalsLocked : Boolean(u.withdrawalsLocked),
    };
  }

  async function adminGetReconciliationQueueCore() {
    const loadCol = async (colName, limitCount = 50) => {
      try {
        const snap = await db.collection(colName).limit(limitCount).get();
        return snap.docs.map((d) => {
          const data = d.data() || {};
          return {
            id: d.id,
            ...data,
            createdAtIso: toIsoSafe(data.createdAt || data.created_at),
            updatedAtIso: toIsoSafe(data.updatedAt || data.updated_at),
          };
        });
      } catch {
        return [];
      }
    };

    const [
      owedRefunds,
      manualReviewQueue,
      reconciliationAlerts,
      systemFailedPayouts,
      pendingClubkonnectOrders,
      pendingSettlements,
    ] = await Promise.all([
      loadCol("owed_refunds"),
      loadCol("manual_review_queue"),
      loadCol("reconciliation_alerts"),
      loadCol("system_failed_payouts"),
      loadCol("admin_pending_clubkonnect_orders"),
      loadCol("admin_pending_settlements"),
    ]);

    const pendingOwedCount = owedRefunds.filter(
      (r) => String(r.status || "").toUpperCase() !== "SETTLED",
    ).length;

    return {
      status: "success",
      counts: {
        pendingOwedRefunds: pendingOwedCount,
        totalOwedRefunds: owedRefunds.length,
        manualReviewQueue: manualReviewQueue.length,
        reconciliationAlerts: reconciliationAlerts.length,
        systemFailedPayouts: systemFailedPayouts.length,
        pendingClubkonnectOrders: pendingClubkonnectOrders.length,
        pendingSettlements: pendingSettlements.length,
      },
      queues: {
        owedRefunds,
        manualReviewQueue,
        reconciliationAlerts,
        systemFailedPayouts,
        pendingClubkonnectOrders,
        pendingSettlements,
      },
    };
  }

  async function adminListAdminsCore() {
    const [flagSnap, roleSnap] = await Promise.all([
      db.collection("users").where("isAdmin", "==", true).get(),
      db.collection("users").where("role", "==", "admin").get(),
    ]);

    const merged = new Map();
    [...flagSnap.docs, ...roleSnap.docs].forEach((d) => merged.set(d.id, d.data() || {}));

    const admins = [];
    for (const [uid, u] of merged.entries()) {
      const effectiveRole = normalizeAdminRole(u.adminRole, u.isAdmin === true || u.role === "admin");
      if (!effectiveRole) continue;
      admins.push({
        uid,
        name:
          `${u.firstName || ""} ${u.lastName || ""}`.trim() ||
          u.fullName ||
          u.userName ||
          u.userEmail ||
          u.email ||
          "PayWaka Admin",
        email: u.userEmail || u.email || "—",
        avatarUrl: u.userPhoto || u.DP || u.photoURL || null,
        adminRole: effectiveRole,
        status: u.status || "Active",
        twoFactorEnabled: Boolean(u.twoFactorEnabled || u.twoFactor),
        grantedBy: u.adminGrantedBy || "legacy",
        grantedAtIso: toIsoSafe(u.adminGrantedAt || u.createdAt),
        lastLoginIso: toIsoSafe(u.lastLogin),
      });
    }

    return { status: "success", admins };
  }

  async function findTargetUser({ uid = null, email = null }) {
    if (uid) {
      const snap = await db.collection("users").doc(uid).get();
      if (snap.exists) return { uid: snap.id, userData: snap.data() || {} };
    }
    if (email) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (auth && typeof auth.getUserByEmail === "function") {
        const authUser = await auth.getUserByEmail(cleanEmail).catch(() => null);
        if (authUser?.uid) {
          const snap = await db.collection("users").doc(authUser.uid).get();
          return {
            uid: authUser.uid,
            userData: snap.exists ? snap.data() || {} : {},
            authUser,
          };
        }
      }
      const [q1, q2] = await Promise.all([
        db.collection("users").where("userEmail", "==", cleanEmail).limit(1).get(),
        db.collection("users").where("email", "==", cleanEmail).limit(1).get(),
      ]);
      const hit = q1.docs[0] || q2.docs[0];
      if (hit) return { uid: hit.id, userData: hit.data() || {} };
    }
    return null;
  }

  async function adminGrantRoleCore({ adminUid, data = {} }) {
    const email = String(data.email || "").trim().toLowerCase();
    const targetUidInput = String(data.targetUid || "").trim();
    const adminRole = String(data.adminRole || "").trim().toLowerCase();

    if (!ADMIN_ROLE_IDS.includes(adminRole)) {
      throw new HttpsError(
        "invalid-argument",
        `Invalid adminRole. Allowed: ${ADMIN_ROLE_IDS.join(", ")}`,
      );
    }
    if (!email && !targetUidInput) {
      throw new HttpsError("invalid-argument", "Target user email or UID is required.");
    }

    const found = await findTargetUser({ uid: targetUidInput || null, email: email || null });
    if (!found) {
      throw new HttpsError(
        "not-found",
        "No existing PayWaka account found for that email/UID. The team member must sign up first.",
      );
    }

    const { uid: targetUid, userData, authUser } = found;
    if (String(userData.status || "").toLowerCase() === "suspended") {
      throw new HttpsError("failed-precondition", "Cannot grant admin privileges to a suspended account.");
    }

    if (auth && typeof auth.setCustomUserClaims === "function") {
      const existingClaims = authUser?.customClaims || (await auth.getUser(targetUid).catch(() => null))?.customClaims || {};
      await auth
        .setCustomUserClaims(targetUid, {
          ...existingClaims,
          admin: true,
          role: "admin",
          adminRole,
        })
        .catch((err) => {
          if (err?.code !== "auth/user-not-found") throw err;
        });
      if (typeof auth.revokeRefreshTokens === "function") {
        await auth.revokeRefreshTokens(targetUid).catch(() => { });
      }
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    await db
      .collection("users")
      .doc(targetUid)
      .set(
        {
          role: "admin",
          isAdmin: true,
          adminRole,
          adminGrantedBy: adminUid,
          adminGrantedAt: now,
          updatedAt: now,
        },
        { merge: true },
      );

    const targetEmail = userData.userEmail || userData.email || email || "";
    await writeAudit({
      adminUid,
      adminRole: ADMIN_ROLES.SUPER_ADMIN,
      category: "Security",
      action: "ADMIN_ROLE_GRANTED",
      event: `Granted ${adminRole} role to ${targetEmail || targetUid}`,
      targetUid,
      details: { adminRole, targetEmail },
    });

    const resend = typeof getResendClient === "function" ? getResendClient() : null;
    if (resend && targetEmail) {
      await resend.emails
        .send({
          from: getResendFromAddress(),
          to: targetEmail,
          subject: `PayWaka Admin Access Granted (${adminRole})`,
          html: `<p>Your PayWaka account has been granted <strong>${adminRole}</strong> administrator access.</p><p>Please sign out and sign back in, and ensure Two-Factor Authentication (2FA) is enabled in Settings.</p>`,
          attachments: typeof getPaywakaLogoAttachment === "function" ? [getPaywakaLogoAttachment()] : [],
        })
        .catch(() => { });
    }

    return {
      status: "success",
      uid: targetUid,
      email: targetEmail,
      adminRole,
    };
  }

  async function adminRevokeRoleCore({ adminUid, data = {} }) {
    const targetUid = String(data.targetUid || "").trim();
    if (!targetUid) throw new HttpsError("invalid-argument", "targetUid is required.");
    if (targetUid === adminUid) {
      throw new HttpsError("failed-precondition", "You cannot revoke your own Super Admin access.");
    }

    const userRef = db.collection("users").doc(targetUid);
    const snap = await userRef.get();
    if (!snap.exists) throw new HttpsError("not-found", "Admin user not found.");

    const u = snap.data() || {};
    const currentRole = normalizeAdminRole(u.adminRole, u.isAdmin === true || u.role === "admin");
    if (currentRole === ADMIN_ROLES.SUPER_ADMIN) {
      const superAdminCount = await countActiveSuperAdmins();
      if (superAdminCount <= 1) {
        throw new HttpsError(
          "failed-precondition",
          "Cannot revoke the last remaining Super Admin on PayWaka.",
        );
      }
    }

    if (auth && typeof auth.setCustomUserClaims === "function") {
      const existingClaims = (await auth.getUser(targetUid).catch(() => null))?.customClaims || {};
      await auth
        .setCustomUserClaims(targetUid, {
          ...existingClaims,
          admin: false,
          role: "customer",
          adminRole: null,
        })
        .catch((err) => {
          if (err?.code !== "auth/user-not-found") throw err;
        });
      if (typeof auth.revokeRefreshTokens === "function") {
        await auth.revokeRefreshTokens(targetUid).catch(() => { });
      }
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    await userRef.set(
      {
        role: u.vendorId ? "vendor" : "customer",
        isAdmin: false,
        adminRole: null,
        adminRevokedBy: adminUid,
        adminRevokedAt: now,
        updatedAt: now,
      },
      { merge: true },
    );

    const targetEmail = u.userEmail || u.email || targetUid;
    await writeAudit({
      adminUid,
      adminRole: ADMIN_ROLES.SUPER_ADMIN,
      category: "Security",
      action: "ADMIN_ROLE_REVOKED",
      event: `Revoked admin access from ${targetEmail}`,
      targetUid,
      details: { previousRole: currentRole },
    });

    return { status: "success", uid: targetUid };
  }

  async function adminGetPlatformSettingsCore() {
    const startMs = Date.now();
    const [settingsSnap, catalogSnap, owedSnap, escalatedSnap] = await Promise.all([
      db.collection("system_settings").doc("platform").get(),
      db.collection("system_cache").doc("bill_catalog_v1").get().catch(() => null),
      db.collection("owed_refunds").where("status", "==", "PENDING_MANUAL").limit(50).get().catch(() => ({ size: 0 })),
      db.collection("disputes").where("status", "==", "escalated").limit(50).get().catch(() => ({ size: 0 })),
    ]);
    const firestoreLatencyMs = Math.max(1, Date.now() - startMs);

    const d = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const catalogData = catalogSnap?.exists ? catalogSnap.data() || {} : {};

    return {
      status: "success",
      settings: {
        workspaceName: d.workspaceName || "PayWaka",
        supportEmail: d.supportEmail || "support@paywakaapp.com",
        currency: d.currency || "NGN",
        maintenanceMode: Boolean(d.maintenanceMode),
        maintenanceMessage:
          d.maintenanceMessage || "PayWaka is performing scheduled maintenance. Please check back shortly.",
        updatedAtIso: toIsoSafe(d.updatedAt),
        updatedBy: d.updatedBy || null,
      },
      health: {
        firestoreLatencyMs,
        catalogLastSyncedIso: catalogData.lastSyncedAtIso || toIsoSafe(catalogData.updatedAt),
        pendingOwedRefunds: owedSnap.size || 0,
        escalatedDisputes: escalatedSnap.size || 0,
      },
    };
  }

  async function adminUpdatePlatformSettingsCore({ adminUid, data = {} }) {
    const workspaceName = String(data.workspaceName || "PayWaka").trim().slice(0, 80) || "PayWaka";
    const supportEmail = String(data.supportEmail || "support@paywakaapp.com").trim().slice(0, 120);
    const currency = ["NGN", "GHS", "USD"].includes(data.currency) ? data.currency : "NGN";
    const maintenanceMode = Boolean(data.maintenanceMode);
    const maintenanceMessage = String(data.maintenanceMessage || "").trim().slice(0, 240);

    const now = admin.firestore.FieldValue.serverTimestamp();
    await db
      .collection("system_settings")
      .doc("platform")
      .set(
        {
          workspaceName,
          supportEmail,
          currency,
          maintenanceMode,
          maintenanceMessage,
          updatedBy: adminUid,
          updatedAt: now,
        },
        { merge: true },
      );

    await writeAudit({
      adminUid,
      adminRole: ADMIN_ROLES.SUPER_ADMIN,
      category: "Settings",
      action: "PLATFORM_SETTINGS_UPDATED",
      event: `Updated platform settings (maintenanceMode=${maintenanceMode}, supportEmail=${supportEmail})`,
      details: { workspaceName, supportEmail, currency, maintenanceMode },
    });

    return await adminGetPlatformSettingsCore();
  }

  return {
    adminGetUserDetailCore,
    adminSetUserRestrictionsCore,
    adminGetReconciliationQueueCore,
    adminListAdminsCore,
    adminGrantRoleCore,
    adminRevokeRoleCore,
    adminGetPlatformSettingsCore,
    adminUpdatePlatformSettingsCore,
  };
}
