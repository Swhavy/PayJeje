import React, { useEffect, useState } from "react";
import {
  ChevronDown,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import useCloudfunc from "@/components/useCloudfunc";
import { useAdminAuth } from "@/components/AdminRoute";
import {
  ADMIN_ROLES,
  ADMIN_ROLE_IDS,
  ADMIN_ROLE_META,
  ROLE_PERMISSIONS,
  getAdminRoleLabel,
} from "@shared/adminRoles";

export default function AdminTeamRolesTab() {
  const { uid: currentAdminUid, hasPermission } = useAdminAuth();
  const { adminListAdmins, adminGrantRole, adminRevokeRole } = useCloudfunc();

  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [emailInput, setEmailInput] = useState("");
  const [roleInput, setRoleInput] = useState(ADMIN_ROLES.SUPPORT_ADMIN);
  const [granting, setGranting] = useState(false);
  const [revokingUid, setRevokingUid] = useState(null);
  const [showCliGuide, setShowCliGuide] = useState(false);

  const loadAdmins = async () => {
    setLoading(true);
    try {
      const res = await adminListAdmins();
      if (res?.status === "success") {
        setAdmins(Array.isArray(res.admins) ? res.admins : []);
      }
    } catch (err) {
      toast.error(err?.message || "Failed to load admin team directory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  const handleGrantRole = async (e) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim();
    if (!cleanEmail) {
      toast.error("Please enter the team member's PayWaka account email.");
      return;
    }
    setGranting(true);
    try {
      const res = await adminGrantRole({
        email: cleanEmail,
        adminRole: roleInput,
      });
      toast.success(
        `Granted ${getAdminRoleLabel(res?.adminRole || roleInput)} role to ${res?.email || cleanEmail}.`,
      );
      setEmailInput("");
      await loadAdmins();
    } catch (err) {
      toast.error(err?.message || "Could not grant admin role.");
    } finally {
      setGranting(false);
    }
  };

  const handleRevokeRole = async (targetAdmin) => {
    setRevokingUid(targetAdmin.uid);
    try {
      await adminRevokeRole({ targetUid: targetAdmin.uid });
      toast.success(`Revoked admin access from ${targetAdmin.email || targetAdmin.name}.`);
      await loadAdmins();
    } catch (err) {
      toast.error(err?.message || "Could not revoke admin role.");
    } finally {
      setRevokingUid(null);
    }
  };

  const canManageTeam = hasPermission("team:manage");

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Admin Team &amp; Role-Based Access Control
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Onboard verified PayWaka team members into scoped administrative roles with Firebase Auth custom claims + Firestore enforcement.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAdmins}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh Directory
        </button>
      </div>

      {/* Founder Bootstrap Runbook Accordion */}
      <div className="rounded-xl border border-brand-400/25 bg-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCliGuide((v) => !v)}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/30 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <Terminal size={16} className="text-brand-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-foreground">
                Founder Super-Admin Bootstrap Runbook (CLI)
              </p>
              <p className="text-[11px] text-muted-foreground">
                How to create the first Super Admin account safely without exposing an HTTP elevation endpoint.
              </p>
            </div>
          </div>
          <ChevronDown
            size={16}
            className={`text-muted-foreground transition-transform ${showCliGuide ? "rotate-180" : ""}`}
          />
        </button>
        {showCliGuide && (
          <div className="px-4 pb-4 pt-2 border-t border-border text-xs space-y-2 text-muted-foreground">
            <ol className="list-decimal list-inside space-y-1.5">
              <li>
                Sign up normally on PayWaka (Google Sign-In recommended), verify your email, and enable{" "}
                <strong className="text-foreground">2FA (TOTP)</strong> in Settings.
              </li>
              <li>
                Run the local Admin SDK CLI script with Firebase project credentials:
                <pre className="mt-1 p-2.5 rounded-lg bg-panel border border-border font-mono text-[11px] text-foreground overflow-x-auto">
                  node functions/scripts/bootstrapSuperAdmin.mjs --email founder@paywakaapp.com
                </pre>
                <span className="text-[11px]">
                  (Add <code className="text-foreground">--emulator</code> when targeting local Firebase Emulators.)
                </span>
              </li>
              <li>
                Sign out and sign back in so your browser fetches the fresh <code className="text-foreground">super_admin</code> custom claim, then manage team roles below.
              </li>
            </ol>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Grant Admin Role Form */}
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus size={16} className="text-brand-400" />
            <h3 className="text-sm font-bold text-foreground">
              Onboard / Update Admin
            </h3>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Team members must already have a PayWaka account (verified Google/Email sign-up) before being assigned an admin role.
          </p>

          <form onSubmit={handleGrantRole} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Existing PayWaka Account Email
              </label>
              <input
                type="email"
                required
                disabled={!canManageTeam || granting}
                placeholder="teammate@paywakaapp.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-400 disabled:opacity-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Assign RBAC Role
              </label>
              <select
                value={roleInput}
                disabled={!canManageTeam || granting}
                onChange={(e) => setRoleInput(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-brand-400 disabled:opacity-50"
              >
                {ADMIN_ROLE_IDS.map((rid) => (
                  <option key={rid} value={rid}>
                    {ADMIN_ROLE_META[rid].label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                {ADMIN_ROLE_META[roleInput]?.description}
              </p>
            </div>

            <button
              type="submit"
              disabled={!canManageTeam || granting}
              className="w-full h-9 rounded-lg bg-brand-500 text-xs font-bold text-brand-500-foreground hover:brightness-110 shadow-sm disabled:opacity-50"
            >
              {granting ? "Granting Role..." : "Grant Admin Role"}
            </button>
          </form>
        </div>

        {/* Active Admins Table */}
        <div className="lg:col-span-2 rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <h3 className="text-sm font-bold text-foreground">
              Active Platform Administrators ({admins.length})
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Claims + Firestore synced
            </span>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-muted-foreground">
              Loading administrator roster...
            </div>
          ) : admins.length === 0 ? (
            <div className="p-10 text-center text-xs text-muted-foreground">
              No administrators found.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {admins.map((adm) => {
                const initials = String(adm.name || "A")
                  .split(" ")
                  .filter(Boolean)
                  .map((x) => x[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
                const isSelf = adm.uid === currentAdminUid;
                return (
                  <div
                    key={adm.uid}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {adm.avatarUrl ? (
                        <img
                          src={adm.avatarUrl}
                          alt={adm.name}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 rounded-full object-cover border border-border shrink-0"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-tint text-xs font-bold text-brand-400 shrink-0">
                          {initials}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs font-bold text-foreground truncate">
                            {adm.name}
                          </p>
                          {isSelf && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                              You
                            </span>
                          )}
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-tint text-brand-400 border border-brand-400/25">
                            {getAdminRoleLabel(adm.adminRole)}
                          </span>
                          {adm.twoFactorEnabled && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-500">
                              <KeyRound size={11} /> 2FA
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {adm.email} • Granted by {adm.grantedBy || "system"}
                        </p>
                      </div>
                    </div>

                    {canManageTeam && !isSelf && (
                      <button
                        type="button"
                        disabled={revokingUid === adm.uid}
                        onClick={() => handleRevokeRole(adm)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-[11px] font-bold hover:bg-destructive/20 disabled:opacity-50 self-start sm:self-auto"
                      >
                        <Trash2 size={12} />
                        {revokingUid === adm.uid ? "Revoking..." : "Revoke Access"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Role Permission Matrix */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={16} className="text-brand-400" />
          <h3 className="text-sm font-bold text-foreground">
            Role Permission Matrix
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {ADMIN_ROLE_IDS.map((rid) => {
            const meta = ADMIN_ROLE_META[rid];
            const perms = ROLE_PERMISSIONS[rid] || [];
            return (
              <div
                key={rid}
                className="rounded-lg border border-border bg-panel p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-foreground">
                    {meta.label}
                  </span>
                  <code className="text-[10px] text-brand-400 font-mono">
                    {rid}
                  </code>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {meta.description}
                </p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {perms.map((p) => (
                    <span
                      key={p}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-card border border-border text-muted-foreground"
                    >
                      {p === "*" ? "all permissions (*)" : p}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
