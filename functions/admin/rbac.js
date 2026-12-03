/**
 * PayWaka Backend Admin RBAC & Verification Guard.
 * Kept self-contained inside `functions/` for clean Cloud Functions deployment.
 * Must stay aligned with `shared/adminRoles.js`.
 */

export const ADMIN_ROLES = {
  SUPER_ADMIN: "super_admin",
  FINANCE_ADMIN: "finance_admin",
  SUPPORT_ADMIN: "support_admin",
  MERCHANT_OPS: "merchant_ops",
  READONLY_AUDITOR: "readonly_auditor",
};

export const ADMIN_ROLE_IDS = Object.values(ADMIN_ROLES);

export const ROLE_PERMISSIONS = {
  [ADMIN_ROLES.SUPER_ADMIN]: ["*"],
  [ADMIN_ROLES.FINANCE_ADMIN]: [
    "dashboard:read",
    "transactions:read",
    "ledger:read",
    "pricing:read",
    "pricing:write",
    "reconciliation:read",
    "settlement:run",
    "users:read",
    "compliance:read",
    "audit:read",
  ],
  [ADMIN_ROLES.SUPPORT_ADMIN]: [
    "dashboard:read",
    "transactions:read",
    "users:read",
    "user:freeze",
    "disputes:read",
    "disputes:resolve",
    "notifications:send",
    "compliance:read",
    "audit:read",
  ],
  [ADMIN_ROLES.MERCHANT_OPS]: [
    "dashboard:read",
    "merchants:read",
    "merchants:write",
    "pricing:read",
    "disputes:read",
    "notifications:send",
  ],
  [ADMIN_ROLES.READONLY_AUDITOR]: [
    "dashboard:read",
    "transactions:read",
    "ledger:read",
    "reconciliation:read",
    "pricing:read",
    "users:read",
    "disputes:read",
    "merchants:read",
    "compliance:read",
    "audit:read",
    "settings:read",
  ],
};

export function normalizeAdminRole(rawRole, isLegacyAdmin = false) {
  const clean = String(rawRole || "").trim().toLowerCase();
  if (ADMIN_ROLE_IDS.includes(clean)) return clean;
  if (clean === "admin" || clean === "super admin" || clean === "superadmin" || isLegacyAdmin) {
    return ADMIN_ROLES.SUPER_ADMIN;
  }
  return null;
}

export function hasAdminPermission(adminRole, permission) {
  const normalized = normalizeAdminRole(adminRole);
  if (!normalized) return false;
  if (!permission) return true;
  const perms = ROLE_PERMISSIONS[normalized] || [];
  return perms.includes("*") || perms.includes(permission);
}

/**
 * Resolves effective admin role from Auth custom claims + Firestore user profile.
 * Denies suspended or closed accounts even if stale claims exist.
 */
export function resolveAdminRoleFromAuthAndDoc({ claims = {}, userData = {} } = {}) {
  const statusLower = String(userData?.status || "").trim().toLowerCase();
  if (statusLower === "suspended" || statusLower === "closed") {
    return null;
  }

  const claimRole = normalizeAdminRole(
    claims?.adminRole,
    claims?.admin === true || claims?.role === "admin",
  );
  const docIsLegacyAdmin = userData?.isAdmin === true || userData?.role === "admin";
  const docRole = normalizeAdminRole(userData?.adminRole, docIsLegacyAdmin);

  // If Firestore explicitly records a role, prefer Firestore (source of truth for revocations/demotions).
  if (docRole) {
    if (claims?.adminRole && ADMIN_ROLE_IDS.includes(String(claims.adminRole).toLowerCase())) {
      return userData?.adminRole ? docRole : String(claims.adminRole).toLowerCase();
    }
    return docRole;
  }

  // Fallback to explicit Auth custom claim when Firestore profile lacks admin fields
  if (claimRole) return claimRole;
  return null;
}

/**
 * Creates role-checked `verifyAdmin(request, requiredPermission)` callable guard.
 * Emulator bypass is disabled by default unless `ALLOW_EMULATOR_ADMIN_BYPASS === "true"`.
 */
export function createVerifyAdmin({ db, HttpsError }) {
  return async function verifyAdmin(request, requiredPermission = null) {
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
    const allowEmulatorBypass =
      isEmulator && String(process.env.ALLOW_EMULATOR_ADMIN_BYPASS || "").toLowerCase() === "true";

    const uid = request?.auth?.uid || (allowEmulatorBypass ? "dev_user_123" : null);
    if (!uid) {
      throw new HttpsError("unauthenticated", "Authentication required.");
    }

    if (allowEmulatorBypass) {
      request._adminAuth = {
        uid,
        adminRole: ADMIN_ROLES.SUPER_ADMIN,
        permissions: ROLE_PERMISSIONS[ADMIN_ROLES.SUPER_ADMIN],
      };
      return uid;
    }

    const userSnap = await db.collection("users").doc(uid).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const claims = request?.auth?.token || {};
    const adminRole = resolveAdminRoleFromAuthAndDoc({ claims, userData });

    if (!adminRole) {
      throw new HttpsError("permission-denied", "Admin privileges required.");
    }
    if (requiredPermission && !hasAdminPermission(adminRole, requiredPermission)) {
      throw new HttpsError(
        "permission-denied",
        `Role "${adminRole}" lacks required permission "${requiredPermission}".`,
      );
    }

    request._adminAuth = {
      uid,
      adminRole,
      permissions: ROLE_PERMISSIONS[adminRole] || [],
    };
    return uid;
  };
}
