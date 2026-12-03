/**
 * Shared PayWaka Admin RBAC definitions (Frontend & Shared Tests).
 * Keep synchronized with `functions/admin/rbac.js`.
 */

export const ADMIN_ROLES = {
  SUPER_ADMIN: "super_admin",
  FINANCE_ADMIN: "finance_admin",
  SUPPORT_ADMIN: "support_admin",
  MERCHANT_OPS: "merchant_ops",
  READONLY_AUDITOR: "readonly_auditor",
};

export const ADMIN_ROLE_IDS = Object.values(ADMIN_ROLES);

export const ADMIN_ROLE_META = {
  [ADMIN_ROLES.SUPER_ADMIN]: {
    id: ADMIN_ROLES.SUPER_ADMIN,
    label: "Super Admin",
    shortLabel: "Super Admin",
    description: "Full platform control: finance, pricing, PSA treasury sweeps, user suspension, settings & team roles.",
    tone: "brand",
  },
  [ADMIN_ROLES.FINANCE_ADMIN]: {
    id: ADMIN_ROLES.FINANCE_ADMIN,
    label: "Finance & Pricing",
    shortLabel: "Finance",
    description: "Ledger margins, data & bill pricing rules, reconciliation queues & internal PSA sweeps.",
    tone: "info",
  },
  [ADMIN_ROLES.SUPPORT_ADMIN]: {
    id: ADMIN_ROLES.SUPPORT_ADMIN,
    label: "Support & Disputes",
    shortLabel: "Support",
    description: "User lookup, withdrawal freeze/unfreeze, Padi disputes & feedback, and notifications.",
    tone: "warning",
  },
  [ADMIN_ROLES.MERCHANT_OPS]: {
    id: ADMIN_ROLES.MERCHANT_OPS,
    label: "Merchant Operations",
    shortLabel: "Merchants",
    description: "Partner meal stores, staff provisioning, voucher disputes, and customer notifications.",
    tone: "success",
  },
  [ADMIN_ROLES.READONLY_AUDITOR]: {
    id: ADMIN_ROLES.READONLY_AUDITOR,
    label: "Compliance Auditor",
    shortLabel: "Auditor",
    description: "Read-only inspection of dashboards, transactions, users, disputes, and audit trails.",
    tone: "muted",
  },
};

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

export function getAdminRoleLabel(adminRole) {
  const normalized = normalizeAdminRole(adminRole);
  return (normalized && ADMIN_ROLE_META[normalized]?.label) || "Admin";
}
