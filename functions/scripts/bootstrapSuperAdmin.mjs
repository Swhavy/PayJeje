#!/usr/bin/env node
/**
 * PayWaka Founder Super-Admin Bootstrap Script (Admin SDK CLI).
 * Run strictly locally with Firebase Admin credentials — never exposed via HTTP.
 *
 * Usage:
 *   node functions/scripts/bootstrapSuperAdmin.mjs --email founder@paywakaapp.com
 *   node functions/scripts/bootstrapSuperAdmin.mjs --email founder@paywakaapp.com --emulator
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import admin from "firebase-admin";
import { ADMIN_ROLES } from "../admin/rbac.js";

function parseArgs(argv) {
  const args = { email: "", uid: "", emulator: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--emulator") args.emulator = true;
    else if (a.startsWith("--email=")) args.email = String(a.slice(8)).trim().toLowerCase();
    else if (a === "--email" && argv[i + 1]) args.email = String(argv[++i]).trim().toLowerCase();
    else if (a.startsWith("--uid=")) args.uid = String(a.slice(6)).trim();
    else if (a === "--uid" && argv[i + 1]) args.uid = String(argv[++i]).trim();
  }
  return args;
}

const { email, uid: uidArg, emulator } = parseArgs(process.argv);
if (!email && !uidArg) {
  console.error("Usage: node functions/scripts/bootstrapSuperAdmin.mjs --email <founder-email> [--emulator]");
  process.exit(1);
}

if (emulator) {
  process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8085";
  process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
} else {
  const envCredPath = String(process.env.GOOGLE_APPLICATION_CREDENTIALS || "").trim();
  const localKeyPath = resolve(dirname(fileURLToPath(import.meta.url)), "../serviceAccountKey.json");

  if (envCredPath && existsSync(envCredPath)) {
    // Use existing GOOGLE_APPLICATION_CREDENTIALS path directly
  } else if (existsSync(localKeyPath)) {
    if (envCredPath) {
      console.warn(
        `[bootstrapSuperAdmin] Configured GOOGLE_APPLICATION_CREDENTIALS file was not found; falling back to ${localKeyPath}.`,
      );
    }
    process.env.GOOGLE_APPLICATION_CREDENTIALS = localKeyPath;
  } else {
    console.error("❌ No valid Firebase Admin credentials file found.");
    if (envCredPath) {
      console.error(`   Checked GOOGLE_APPLICATION_CREDENTIALS path (missing): ${envCredPath}`);
    }
    console.error(`   Checked local fallback path (missing): ${localKeyPath}`);
    console.error(
      "   Fix: Download a Firebase Admin SDK JSON key and either set $env:GOOGLE_APPLICATION_CREDENTIALS to its real path or save it at functions/serviceAccountKey.json.",
    );
    process.exit(1);
  }
}

if (!admin.apps.length) {
  admin.initializeApp(emulator ? { projectId: process.env.GCLOUD_PROJECT || "vtu-site-43118" } : undefined);
}

const auth = admin.auth();
const db = admin.firestore();

async function run() {
  const userRecord = uidArg
    ? await auth.getUser(uidArg)
    : await auth.getUserByEmail(email);

  const uid = userRecord.uid;
  const existingClaims = userRecord.customClaims || {};

  await auth.setCustomUserClaims(uid, {
    ...existingClaims,
    admin: true,
    role: "admin",
    adminRole: ADMIN_ROLES.SUPER_ADMIN,
  });

  if (typeof auth.revokeRefreshTokens === "function") {
    await auth.revokeRefreshTokens(uid);
  }

  const now = admin.firestore.FieldValue.serverTimestamp();
  await db
    .collection("users")
    .doc(uid)
    .set(
      {
        role: "admin",
        isAdmin: true,
        adminRole: ADMIN_ROLES.SUPER_ADMIN,
        adminGrantedBy: "bootstrap-cli",
        adminGrantedAt: now,
        updatedAt: now,
      },
      { merge: true },
    );

  await db.collection("admin_audit_logs").add({
    actor: "bootstrap-cli",
    role: ADMIN_ROLES.SUPER_ADMIN,
    category: "Security",
    action: "BOOTSTRAP_SUPER_ADMIN",
    event: `Bootstrapped super_admin for ${userRecord.email || uid}`,
    targetUid: uid,
    details: { emulator },
    createdAt: now,
    created_at: new Date().toISOString(),
  });

  console.log("✅ Super Admin bootstrapped successfully:");
  console.log(`   UID:   ${uid}`);
  console.log(`   Email: ${userRecord.email || email}`);
  console.log(`   Role:  ${ADMIN_ROLES.SUPER_ADMIN}`);
  console.log("\nNext steps:");
  console.log("  1. Sign out of PayWaka and sign back in so your browser receives the new token claims.");
  console.log("  2. Ensure Two-Factor Authentication (2FA) is enabled under Settings.");
  console.log("  3. Open /admin to manage your PayWaka Admin Team & Roles.");
}

run().catch((err) => {
  console.error("❌ Failed to bootstrap Super Admin:", err?.message || err);
  if (err?.code === "auth/user-not-found" && emulator) {
    console.error(
      "   Hint: The Firebase Auth emulator starts empty unless you signed up this account during the current emulator session (or imported data). Sign up that email in the app first, then re-run this script.",
    );
  }
  process.exit(1);
});
