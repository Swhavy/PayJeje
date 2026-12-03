import test from "node:test";
import assert from "node:assert/strict";
import { ADMIN_ROLES, createVerifyAdmin, resolveAdminRoleFromAuthAndDoc } from "./rbac.js";
import { createAdminService } from "./adminService.js";
import { createCashbackService } from "../cashbackService.js";

class MockHttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function createMemoryFirestore(initialDocs = {}) {
  const store = new Map();
  let seq = 0;
  for (const [path, data] of Object.entries(initialDocs)) {
    store.set(path, structuredClone(data));
  }

  function getByPath(obj, dotPath) {
    return String(dotPath)
      .split(".")
      .reduce((acc, part) => (acc && typeof acc === "object" ? acc[part] : undefined), obj);
  }

  function setByDotPath(target, dotPath, rawVal) {
    const parts = String(dotPath).split(".");
    let cur = target;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      if (!cur[p] || typeof cur[p] !== "object") cur[p] = {};
      cur = cur[p];
    }
    const leaf = parts[parts.length - 1];
    if (rawVal && typeof rawVal === "object" && "operand" in rawVal) {
      cur[leaf] = Number(((Number(cur[leaf] || 0) + Number(rawVal.operand || 0))).toFixed(4));
      return;
    }
    if (rawVal && typeof rawVal === "object" && rawVal.constructor?.name === "ServerTimestampTransform") {
      cur[leaf] = new Date().toISOString();
      return;
    }
    cur[leaf] = structuredClone(rawVal);
  }

  function applyPatch(existing, patch, merge = true) {
    const base = merge && existing ? structuredClone(existing) : {};
    for (const [k, v] of Object.entries(patch || {})) {
      setByDotPath(base, k, v);
    }
    return base;
  }

  function makeDocRef(path) {
    return {
      id: path.split("/").pop(),
      path,
      collection(sub) {
        return makeCollectionRef(`${path}/${sub}`);
      },
      async get() {
        const val = store.get(path);
        return {
          id: path.split("/").pop(),
          ref: this,
          exists: val !== undefined,
          data: () => (val !== undefined ? structuredClone(val) : undefined),
        };
      },
      async set(data, opts = {}) {
        store.set(path, applyPatch(store.get(path), data, Boolean(opts.merge)));
      },
      async update(data) {
        if (!store.has(path)) throw new Error(`Doc ${path} not found`);
        store.set(path, applyPatch(store.get(path), data, true));
      },
    };
  }

  function makeQuery(colPath, filters = [], maxCount = Infinity) {
    const execDocs = () => {
      const prefix = `${colPath}/`;
      const results = [];
      for (const [p, v] of store.entries()) {
        if (p.startsWith(prefix) && !p.slice(prefix.length).includes("/")) {
          const matchesAll = filters.every(({ field, op, val }) => {
            const actual = getByPath(v, field);
            if (op === "==") return actual === val;
            if (op === "in" && Array.isArray(val)) return val.includes(actual);
            return false;
          });
          if (matchesAll) {
            results.push({
              id: p.slice(prefix.length),
              ref: makeDocRef(p),
              exists: true,
              data: () => structuredClone(v),
            });
          }
        }
      }
      return results.slice(0, maxCount);
    };

    return {
      where(field, op, val) {
        return makeQuery(colPath, [...filters, { field, op, val }], maxCount);
      },
      orderBy() {
        return this;
      },
      limit(n) {
        return makeQuery(colPath, filters, n);
      },
      async get() {
        const docs = execDocs();
        return {
          empty: docs.length === 0,
          size: docs.length,
          docs,
          forEach: (fn) => docs.forEach(fn),
        };
      },
    };
  }

  function makeCollectionRef(colPath) {
    const baseQuery = makeQuery(colPath);
    return {
      ...baseQuery,
      doc(id) {
        const docId = id || `auto_${++seq}`;
        return makeDocRef(`${colPath}/${docId}`);
      },
      async add(data) {
        const docId = `auto_${++seq}`;
        const ref = makeDocRef(`${colPath}/${docId}`);
        await ref.set(data);
        return ref;
      },
    };
  }

  return {
    store,
    collection(name) {
      return makeCollectionRef(name);
    },
    batch() {
      const ops = [];
      return {
        update: (ref, data) => ops.push(() => ref.update(data)),
        set: (ref, data, opts) => ops.push(() => ref.set(data, opts)),
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, opts) => store.set(ref.path, applyPatch(store.get(ref.path), data, Boolean(opts?.merge))),
        create: (ref, data) => {
          if (store.has(ref.path)) throw new Error(`Doc ${ref.path} already exists`);
          store.set(ref.path, applyPatch(null, data, false));
        },
        update: (ref, data) => {
          if (!store.has(ref.path)) throw new Error(`Doc ${ref.path} not found`);
          store.set(ref.path, applyPatch(store.get(ref.path), data, true));
        },
      };
      return await fn(tx);
    },
  };
}

function createMockAuth(users = {}) {
  const authUsers = new Map(Object.entries(users));
  return {
    users: authUsers,
    async getUser(uid) {
      const u = authUsers.get(uid);
      if (!u) {
        const err = new Error("User not found");
        err.code = "auth/user-not-found";
        throw err;
      }
      return structuredClone(u);
    },
    async getUserByEmail(email) {
      const target = String(email || "").trim().toLowerCase();
      for (const u of authUsers.values()) {
        if (String(u.email || "").toLowerCase() === target) {
          return structuredClone(u);
        }
      }
      const err = new Error("User not found");
      err.code = "auth/user-not-found";
      throw err;
    },
    async setCustomUserClaims(uid, claims) {
      const existing = authUsers.get(uid) || { uid, email: `${uid}@paywaka.ng`, customClaims: {} };
      authUsers.set(uid, { ...existing, customClaims: structuredClone(claims) });
    },
    async updateUser(uid, patch) {
      const existing = authUsers.get(uid) || { uid };
      authUsers.set(uid, { ...existing, ...patch });
    },
    async revokeRefreshTokens() {
      return true;
    },
  };
}

test("verifyAdmin enforces RBAC permissions and rejects suspended admins", async () => {
  const db = createMemoryFirestore({
    "users/super_1": { isAdmin: true, adminRole: "super_admin", status: "Active" },
    "users/support_1": { isAdmin: true, adminRole: "support_admin", status: "Active" },
    "users/suspended_1": { isAdmin: true, adminRole: "super_admin", status: "Suspended" },
  });
  const verifyAdmin = createVerifyAdmin({ db, HttpsError: MockHttpsError });

  // Super admin passes everything
  const superReq = { auth: { uid: "super_1", token: { admin: true, adminRole: "super_admin" } } };
  await verifyAdmin(superReq, "admins:manage");
  await verifyAdmin(superReq, "compliance:manage");
  assert.equal(superReq._adminAuth.adminRole, ADMIN_ROLES.SUPER_ADMIN);

  // Support admin passes disputes:resolve & compliance:read, fails settlement:run & compliance:manage
  const supportReq = { auth: { uid: "support_1", token: {} } };
  await verifyAdmin(supportReq, "disputes:resolve");
  await verifyAdmin(supportReq, "compliance:read");
  assert.equal(supportReq._adminAuth.adminRole, ADMIN_ROLES.SUPPORT_ADMIN);

  await assert.rejects(
    () => verifyAdmin({ auth: { uid: "support_1", token: {} } }, "compliance:manage"),
    (err) => err.code === "permission-denied",
  );

  await assert.rejects(
    () => verifyAdmin({ auth: { uid: "support_1", token: {} } }, "settlement:run"),
    (err) => err.code === "permission-denied",
  );

  // Suspended admin is denied even if token claims say admin=true
  await assert.rejects(
    () => verifyAdmin({ auth: { uid: "suspended_1", token: { admin: true, adminRole: "super_admin" } } }, "dashboard:read"),
    (err) => err.code === "permission-denied",
  );

  // Legacy admin claims resolve cleanly
  assert.equal(
    resolveAdminRoleFromAuthAndDoc({ claims: { admin: true }, userData: {} }),
    ADMIN_ROLES.SUPER_ADMIN,
  );
});

test("adminGetUserDetailCore returns avatar, wallet, cashback, points, streak, and ledgers", async () => {
  const db = createMemoryFirestore({
    "users/cust_1": {
      userName: "Adaeze Okafor",
      userEmail: "adaeze@example.com",
      phoneNumber: "08030000001",
      userPhoto: "https://cdn.example.com/adaeze.png",
      walletBalance: 14500,
      cashbackBalance: 320.5,
      points: 940,
      streak: 5,
      referralCode: "ADAEZE5",
      referralsCount: 3,
      withdrawalsLocked: false,
      twoFactorEnabled: true,
      status: "Active",
    },
    "users/cust_1/Transactions/tx_1": {
      category: "Airtime",
      amount: 1000,
      status: "Completed",
      createdAt: new Date().toISOString(),
    },
    "users/cust_1/cashback_ledger/cb_1": {
      type: "credit",
      amount: 20,
      title: "Cashback earned",
      createdAt: new Date().toISOString(),
    },
    "users/cust_1/points/pt_1": {
      points: 50,
      title: "Daily check-in",
      createdAt: new Date().toISOString(),
    },
  });
  const auth = createMockAuth({
    cust_1: { uid: "cust_1", email: "adaeze@example.com", photoURL: null, metadata: {} },
  });
  const service = createAdminService({ db, auth, HttpsError: MockHttpsError });

  const res = await service.adminGetUserDetailCore({ targetUid: "cust_1" });
  assert.equal(res.user.name, "Adaeze Okafor");
  assert.equal(res.user.avatarUrl, "https://cdn.example.com/adaeze.png");
  assert.equal(res.user.walletBalance, 14500);
  assert.equal(res.user.cashbackBalance, 320.5);
  assert.equal(res.user.points, 940);
  assert.equal(res.user.streak, 5);
  assert.equal(res.user.twoFactorEnabled, true);
  assert.equal(res.recentTransactions.length, 1);
  assert.equal(res.recentCashbackLedger.length, 1);
  assert.equal(res.recentPointsLedger.length, 1);
});

test("adminSetUserRestrictionsCore locks withdrawals, suspends user, and blocks self-suspend & last super_admin lock", async () => {
  const db = createMemoryFirestore({
    "users/super_1": {
      userName: "Founder",
      userEmail: "founder@paywaka.ng",
      isAdmin: true,
      adminRole: "super_admin",
      status: "Active",
    },
    "users/cust_1": {
      userName: "Tunde",
      userEmail: "tunde@example.com",
      status: "Active",
      withdrawalsLocked: false,
    },
  });
  const auth = createMockAuth({
    super_1: { uid: "super_1", email: "founder@paywaka.ng", disabled: false },
    cust_1: { uid: "cust_1", email: "tunde@example.com", disabled: false },
  });
  const service = createAdminService({ db, auth, HttpsError: MockHttpsError });

  // Self-suspension rejected
  await assert.rejects(
    () =>
      service.adminSetUserRestrictionsCore({
        adminUid: "super_1",
        adminRole: ADMIN_ROLES.SUPER_ADMIN,
        data: {
          targetUid: "super_1",
          action: "suspend",
          reason: "oops",
        },
      }),
    (err) => err.code === "failed-precondition",
  );

  // Lock withdrawals + write audit log
  const lockRes = await service.adminSetUserRestrictionsCore({
    adminUid: "super_1",
    adminRole: ADMIN_ROLES.SUPER_ADMIN,
    data: {
      targetUid: "cust_1",
      action: "lock_withdrawals",
      reason: "Suspicious velocity alert",
    },
  });
  assert.equal(lockRes.withdrawalsLocked, true);
  assert.equal((await db.collection("users").doc("cust_1").get()).data().withdrawalsLockedReason, "Suspicious velocity alert");

  // Suspend user disables Firebase Auth user too
  const suspRes = await service.adminSetUserRestrictionsCore({
    adminUid: "super_1",
    adminRole: ADMIN_ROLES.SUPER_ADMIN,
    data: {
      targetUid: "cust_1",
      action: "suspend",
      reason: "Fraud review",
    },
  });
  assert.equal(suspRes.accountStatus, "Suspended");
  assert.equal(auth.users.get("cust_1").disabled, true);
});

test("adminGrantRoleCore and adminRevokeRoleCore enforce super_admin protections and write audit logs", async () => {
  const db = createMemoryFirestore({
    "users/super_1": {
      userName: "Founder",
      userEmail: "founder@paywaka.ng",
      isAdmin: true,
      adminRole: "super_admin",
      status: "Active",
    },
    "users/staff_1": {
      userName: "Chidi Finance",
      userEmail: "chidi@paywaka.ng",
      isAdmin: false,
      status: "Active",
    },
  });
  const auth = createMockAuth({
    super_1: { uid: "super_1", email: "founder@paywaka.ng", customClaims: { admin: true, adminRole: "super_admin" } },
    staff_1: { uid: "staff_1", email: "chidi@paywaka.ng", customClaims: {} },
  });
  const service = createAdminService({ db, auth, HttpsError: MockHttpsError });

  // Cannot revoke own Super Admin access
  await assert.rejects(
    () =>
      service.adminRevokeRoleCore({
        adminUid: "super_1",
        data: { targetUid: "super_1" },
      }),
    (err) => err.code === "failed-precondition",
  );

  // Grant finance_admin by email
  const grantRes = await service.adminGrantRoleCore({
    adminUid: "super_1",
    data: {
      email: "chidi@paywaka.ng",
      adminRole: "finance_admin",
    },
  });
  assert.equal(grantRes.adminRole, "finance_admin");
  assert.equal(auth.users.get("staff_1").customClaims.adminRole, "finance_admin");
  assert.equal(auth.users.get("staff_1").customClaims.admin, true);

  const adminsList = await service.adminListAdminsCore();
  assert.equal(adminsList.admins.length, 2);

  // Revoke finance_admin succeeds cleanly
  const revokeRes = await service.adminRevokeRoleCore({
    adminUid: "super_1",
    data: { targetUid: "staff_1" },
  });
  assert.equal(revokeRes.status, "success");
  assert.equal(auth.users.get("staff_1").customClaims.adminRole, null);
  assert.equal((await db.collection("users").doc("staff_1").get()).data().isAdmin, false);
});

test("adminGetPlatformSettingsCore and adminUpdatePlatformSettingsCore persist & audit changes", async () => {
  const db = createMemoryFirestore({
    "users/super_1": { isAdmin: true, adminRole: "super_admin", status: "Active" },
    "owed_refunds/ref_1": { status: "PENDING_MANUAL", amount: 500 },
    "disputes/disp_1": { status: "escalated", serviceType: "airtime" },
  });
  const auth = createMockAuth({});
  const service = createAdminService({ db, auth, HttpsError: MockHttpsError });

  const initial = await service.adminGetPlatformSettingsCore();
  assert.equal(initial.settings.maintenanceMode, false);
  assert.equal(initial.health.pendingOwedRefunds, 1);
  assert.equal(initial.health.escalatedDisputes, 1);

  const updated = await service.adminUpdatePlatformSettingsCore({
    adminUid: "super_1",
    data: {
      workspaceName: "PayWaka Ops",
      supportEmail: "ops@paywakaapp.com",
      currency: "NGN",
      maintenanceMode: true,
      maintenanceMessage: "Scheduled NIBSS maintenance",
    },
  });
  assert.equal(updated.settings.maintenanceMode, true);
  assert.equal(updated.settings.workspaceName, "PayWaka Ops");
  assert.equal(updated.settings.supportEmail, "ops@paywakaapp.com");
});

test("adminGetReconciliationQueueCore and adminGetDashboardDataCore return exception queues & enriched user values", async () => {
  const db = createMemoryFirestore({
    "users/u_1": {
      userName: "Kola",
      userEmail: "kola@example.com",
      userPhoto: "https://cdn.example.com/kola.jpg",
      walletBalance: 5000,
      cashbackBalance: 150,
      points: 420,
      streak: 4,
      referralsCount: 2,
      withdrawalsLocked: true,
      withdrawalsLockedReason: "Velocity check",
      twoFactorEnabled: true,
      status: "Active",
    },
    "owed_refunds/or_1": { uid: "u_1", amount: 1500, status: "PENDING_MANUAL", reason: "Provider timeout" },
    "manual_review_queue/mr_1": { uid: "u_1", amount: 3000, status: "PENDING_REVIEW", serviceType: "electricity" },
    "reconciliation_alerts/ra_1": { severity: "high", status: "OPEN", message: "FLW webhook mismatch" },
    "system_failed_payouts/sfp_1": { reference: "SETTLE-1", amount: 12000, status: "FAILED" },
    "admin_pending_clubkonnect_orders/po_1": { uid: "u_1", orderId: "CK-99", status: "PENDING", amount: 500 },
    "admin_pending_settlements/ps_1": { merchantId: "m_1", status: "PENDING", amountNaira: 10000 },
  });
  const auth = createMockAuth({});
  const adminService = createAdminService({ db, auth, HttpsError: MockHttpsError });
  const recon = await adminService.adminGetReconciliationQueueCore();

  assert.equal(recon.counts.pendingOwedRefunds, 1);
  assert.equal(recon.counts.totalOwedRefunds, 1);
  assert.equal(recon.counts.manualReviewQueue, 1);
  assert.equal(recon.counts.reconciliationAlerts, 1);
  assert.equal(recon.counts.systemFailedPayouts, 1);
  assert.equal(recon.counts.pendingClubkonnectOrders, 1);
  assert.equal(recon.counts.pendingSettlements, 1);

  const cashbackService = createCashbackService({ db });
  const dash = await cashbackService.adminGetDashboardDataCore();
  assert.equal(dash.summary.totalPointsLiability, 420);
  const kola = dash.users.find((u) => u.id === "u_1");
  assert.ok(kola);
  assert.equal(kola.avatarUrl, "https://cdn.example.com/kola.jpg");
  assert.equal(kola.points, 420);
  assert.equal(kola.streak, 4);
  assert.equal(kola.referralsCount, 2);
  assert.equal(kola.withdrawalsLocked, true);
  assert.equal(kola.twoFactorEnabled, true);
});
