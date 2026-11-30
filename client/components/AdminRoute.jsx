import { createContext, useContext, useState, useEffect } from "react";
import { Navigate, Link } from "react-router-dom";
import { auth, db } from "@/firebaseConfig";
import { doc, getDoc } from "firebase/firestore";
import { ShieldAlert, ArrowLeft, Lock } from "lucide-react";
import PaywakaLoader from "@/components/ui/PaywakaLoader";
import {
  getAdminRoleLabel,
  hasAdminPermission,
  normalizeAdminRole,
} from "@shared/adminRoles";

export const AdminAuthContext = createContext({
  uid: null,
  email: "",
  displayName: "",
  avatarUrl: null,
  adminRole: null,
  adminRoleLabel: "Admin",
  hasPermission: () => false,
});

export function useAdminAuth() {
  return useContext(AdminAuthContext);
}

/**
 * AdminRoute - Authoritative Role-Aware Guard for PayWaka Admin Surfaces.
 */
export default function AdminRoute({ children, requiredPermission = null }) {
  const [authStatus, setAuthStatus] = useState("checking"); // "checking" | "unauthenticated" | "authorized" | "denied"
  const [userSummary, setUserSummary] = useState(null);

  useEffect(() => {
    let isMounted = true;

    const verifyAdminPrivilege = async (user) => {
      if (!user) {
        if (isMounted) setAuthStatus("unauthenticated");
        return;
      }

      try {
        const [userSnap, tokenResult] = await Promise.all([
          getDoc(doc(db, "users", user.uid)),
          user.getIdTokenResult().catch(() => null),
        ]);

        if (!isMounted) return;

        const data = userSnap.exists() ? userSnap.data() || {} : {};
        const claims = tokenResult?.claims || {};
        const isSuspended = String(data.status || "").trim().toLowerCase() === "suspended";

        const docRole = normalizeAdminRole(
          data.adminRole,
          data.isAdmin === true || data.role === "admin",
        );
        const claimRole = normalizeAdminRole(
          claims.adminRole,
          claims.admin === true || claims.role === "admin",
        );
        const effectiveRole = isSuspended ? null : docRole || claimRole;

        const displayName =
          `${data.firstName || ""} ${data.lastName || ""}`.trim() ||
          data.fullName ||
          data.userName ||
          user.displayName ||
          user.email ||
          "PayWaka Admin";

        const summary = {
          uid: user.uid,
          email: user.email || data.userEmail || data.email || "",
          displayName,
          avatarUrl: data.userPhoto || data.DP || data.photoURL || user.photoURL || null,
          adminRole: effectiveRole,
          adminRoleLabel: getAdminRoleLabel(effectiveRole),
          isSuspended,
        };
        setUserSummary(summary);

        if (effectiveRole) {
          setAuthStatus("authorized");
        } else {
          setAuthStatus("denied");
        }
      } catch (err) {
        console.error("[AdminRoute] Failed to verify administrator privilege:", err);
        if (isMounted) setAuthStatus("denied");
      }
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (!user) {
        if (isMounted) setAuthStatus("unauthenticated");
      } else {
        verifyAdminPrivilege(user);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  if (authStatus === "checking") {
    return (
      <PaywakaLoader
        variant="overlay"
        label="Verifying Administrator Authorization..."
      />
    );
  }

  if (authStatus === "unauthenticated") {
    return <Navigate to="/auth/login" replace />;
  }

  const lacksPermission =
    authStatus === "authorized" &&
    requiredPermission &&
    !hasAdminPermission(userSummary?.adminRole, requiredPermission);

  if (authStatus === "denied" || lacksPermission) {
    return (
      <div className="min-h-screen pw-app-canvas text-foreground flex items-center justify-center p-4">
        <div className="max-w-md w-full pw-glass-hero border-destructive/25 p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 pw-tile-ruby rounded-2xl mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-destructive/10 text-destructive border border-destructive/25">
              <Lock className="w-3 h-3" /> Restricted Surface • 403
            </div>
            <h1 className="text-xl font-black text-foreground tracking-tight">
              {lacksPermission ? "Insufficient Role Permissions" : "Administrator Access Required"}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Your account{" "}
              {userSummary?.email ? (
                <span className="text-foreground font-semibold">({userSummary.email})</span>
              ) : null}{" "}
              {lacksPermission
                ? `holds the "${userSummary?.adminRoleLabel}" role, which cannot access this PayWaka Admin module.`
                : userSummary?.isSuspended
                  ? "is currently suspended and cannot access the PayWaka Admin Console."
                  : "does not have platform administrator permissions to access the PayWaka Admin Console."}
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
            <Link
              to={lacksPermission ? "/admin" : "/dashboard"}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-pill pw-panel hover:bg-muted/80 text-foreground text-xs font-bold transition"
            >
              <ArrowLeft className="w-4 h-4" />
              {lacksPermission ? "Back to Admin Home" : "Return to App"}
            </Link>
            <Link
              to="/auth/login"
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-pill bg-brand-500 hover:brightness-110 text-brand-500-foreground text-xs font-black transition shadow-sm"
            >
              Admin Sign In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const ctxValue = {
    uid: userSummary?.uid || null,
    email: userSummary?.email || "",
    displayName: userSummary?.displayName || "PayWaka Admin",
    avatarUrl: userSummary?.avatarUrl || null,
    adminRole: userSummary?.adminRole || null,
    adminRoleLabel: userSummary?.adminRoleLabel || "Admin",
    hasPermission: (perm) => hasAdminPermission(userSummary?.adminRole, perm),
  };

  return (
    <AdminAuthContext.Provider value={ctxValue}>
      {children}
    </AdminAuthContext.Provider>
  );
}
