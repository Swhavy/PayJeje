import { describe, expect, it } from "vitest";
import {
  ADMIN_ROLES,
  ADMIN_ROLE_IDS,
  ADMIN_ROLE_META,
  ROLE_PERMISSIONS,
  getAdminRoleLabel,
  hasAdminPermission,
  normalizeAdminRole,
} from "@shared/adminRoles";

describe("shared adminRoles RBAC model", () => {
  it("defines the 5 canonical admin roles", () => {
    expect(ADMIN_ROLE_IDS).toEqual([
      ADMIN_ROLES.SUPER_ADMIN,
      ADMIN_ROLES.FINANCE_ADMIN,
      ADMIN_ROLES.SUPPORT_ADMIN,
      ADMIN_ROLES.MERCHANT_OPS,
      ADMIN_ROLES.READONLY_AUDITOR,
    ]);
    for (const roleId of ADMIN_ROLE_IDS) {
      expect(ADMIN_ROLE_META[roleId]?.label).toBeTruthy();
      expect(Array.isArray(ROLE_PERMISSIONS[roleId])).toBe(true);
    }
  });

  it("normalizes legacy boolean/string admin markers safely", () => {
    expect(normalizeAdminRole("super_admin")).toBe(ADMIN_ROLES.SUPER_ADMIN);
    expect(normalizeAdminRole("FINANCE_ADMIN")).toBe(ADMIN_ROLES.FINANCE_ADMIN);
    expect(normalizeAdminRole("unknown_role", true)).toBe(ADMIN_ROLES.SUPER_ADMIN);
    expect(normalizeAdminRole("", false)).toBeNull();
  });

  it("enforces fine-grained role permissions accurately", () => {
    expect(hasAdminPermission(ADMIN_ROLES.SUPER_ADMIN, "admins:manage")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.SUPER_ADMIN, "any:permission")).toBe(true);

    expect(hasAdminPermission(ADMIN_ROLES.FINANCE_ADMIN, "settlement:run")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.FINANCE_ADMIN, "pricing:write")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.FINANCE_ADMIN, "compliance:read")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.FINANCE_ADMIN, "user:suspend")).toBe(false);
    expect(hasAdminPermission(ADMIN_ROLES.FINANCE_ADMIN, "admins:manage")).toBe(false);

    expect(hasAdminPermission(ADMIN_ROLES.SUPPORT_ADMIN, "disputes:resolve")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.SUPPORT_ADMIN, "user:freeze")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.SUPPORT_ADMIN, "compliance:read")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.SUPPORT_ADMIN, "pricing:write")).toBe(false);

    expect(hasAdminPermission(ADMIN_ROLES.MERCHANT_OPS, "merchants:write")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.MERCHANT_OPS, "settlement:run")).toBe(false);

    expect(hasAdminPermission(ADMIN_ROLES.READONLY_AUDITOR, "dashboard:read")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.READONLY_AUDITOR, "transactions:read")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.READONLY_AUDITOR, "compliance:read")).toBe(true);
    expect(hasAdminPermission(ADMIN_ROLES.READONLY_AUDITOR, "compliance:manage")).toBe(false);
    expect(hasAdminPermission(ADMIN_ROLES.READONLY_AUDITOR, "user:suspend")).toBe(false);
    expect(hasAdminPermission(ADMIN_ROLES.READONLY_AUDITOR, "settings:write")).toBe(false);
  });

  it("returns human-readable labels for all roles", () => {
    expect(getAdminRoleLabel(ADMIN_ROLES.SUPER_ADMIN)).toBe("Super Admin");
    expect(getAdminRoleLabel(ADMIN_ROLES.FINANCE_ADMIN)).toBe("Finance & Pricing");
    expect(getAdminRoleLabel(ADMIN_ROLES.SUPPORT_ADMIN)).toBe("Support & Disputes");
    expect(getAdminRoleLabel(ADMIN_ROLES.MERCHANT_OPS)).toBe("Merchant Operations");
    expect(getAdminRoleLabel(ADMIN_ROLES.READONLY_AUDITOR)).toBe("Compliance Auditor");
    expect(getAdminRoleLabel(null)).toBe("Admin");
  });
});
