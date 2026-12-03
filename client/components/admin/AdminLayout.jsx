import React, { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Bell,
  BookOpen,
  CircleDollarSign,
  Database,
  FileClock,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Store,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useAdminAuth } from "@/components/AdminRoute";
import { ASSISTANT_NAME } from "@/lib/padiConfig";

/**
 * Unified Obsidian Ember Emerald Admin Console Shell.
 * Shared across `/admin`, `/admin/data-pricing`, `/admin/disputes`, and `/admin/merchants/provision`.
 */
export default function AdminLayout({
  children,
  title = "Admin Console",
  subtitle = "",
  activeNavId = null,
  onSelectDashboardTab = null,
  counts = {},
  onRefresh = null,
  refreshing = false,
  headerActions = null,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const reduxUser = useSelector((state) => state?.user?.user) || {};
  const adminCtx = useAdminAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const hasPerm = (perm) => !perm || adminCtx.hasPermission(perm);

  const navGroups = useMemo(() => {
    const groups = [
      {
        label: "Workspace",
        items: [
          {
            id: "Overview",
            label: "Overview",
            icon: LayoutDashboard,
            permission: "dashboard:read",
            tab: "Overview",
          },
          {
            id: "Transactions",
            label: "Transactions",
            icon: CircleDollarSign,
            permission: "transactions:read",
            tab: "Transactions",
            count: counts.transactions,
          },
          {
            id: "Ledger",
            label: "Ledger & Margins",
            icon: BarChart3,
            permission: "ledger:read",
            tab: "Ledger",
          },
          {
            id: "Reconciliation",
            label: "Reconciliation & Ops",
            icon: Activity,
            permission: "reconciliation:read",
            tab: "Reconciliation",
            badge: counts.pendingOps > 0 ? String(counts.pendingOps) : null,
          },
        ],
      },
      {
        label: "Products & Support",
        items: [
          {
            id: "Pricing",
            label: "Data & Bill Pricing",
            icon: Database,
            permission: "pricing:read",
            to: "/admin/data-pricing",
            badge: "Engine",
          },
          {
            id: "Disputes",
            label: `${ASSISTANT_NAME} Disputes`,
            icon: AlertCircle,
            permission: "disputes:read",
            to: "/admin/disputes",
          },
          {
            id: "Merchants",
            label: "Meal Merchants",
            icon: Store,
            permission: "merchants:read",
            to: "/admin/merchants/provision",
          },
        ],
      },
      {
        label: "People & Comms",
        items: [
          {
            id: "Users",
            label: "Users & Balances",
            icon: Users,
            permission: "users:read",
            tab: "Users",
            count: counts.users,
          },
          {
            id: "Notifications",
            label: "Notifications",
            icon: Bell,
            permission: "notifications:send",
            tab: "Notifications",
          },
          {
            id: "Team",
            label: "Admin Team & Roles",
            icon: UserCog,
            permission: "team:manage",
            tab: "Team",
          },
        ],
      },
      {
        label: "Governance",
        items: [
          {
            id: "Audit",
            label: "Audit Log",
            icon: FileClock,
            permission: "audit:read",
            tab: "Audit",
          },
          {
            id: "Compliance",
            label: "Compliance",
            icon: ShieldCheck,
            permission: "compliance:read",
            tab: "Compliance",
          },
          {
            id: "Settings",
            label: "Platform Settings",
            icon: Settings2,
            permission: "settings:read",
            tab: "Settings",
          },
        ],
      },
    ];

    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => hasPerm(it.permission)),
      }))
      .filter((g) => g.items.length > 0);
  }, [counts.transactions, counts.users, counts.pendingOps, adminCtx.adminRole]);

  const resolvedName =
    adminCtx.displayName ||
    `${reduxUser.firstName || ""} ${reduxUser.lastName || ""}`.trim() ||
    reduxUser.userName ||
    "PayWaka Admin";
  const resolvedEmail = adminCtx.email || reduxUser.userEmail || reduxUser.email || "";
  const resolvedAvatar =
    adminCtx.avatarUrl || reduxUser.userPhoto || reduxUser.DP || reduxUser.photoURL || null;
  const initials = resolvedName
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "PW";

  const handleNavClick = (item) => {
    setMobileMenuOpen(false);
    if (item.to) {
      navigate(item.to);
      return;
    }
    if (location.pathname === "/admin" && typeof onSelectDashboardTab === "function") {
      onSelectDashboardTab(item.tab);
      return;
    }
    navigate(item.tab === "Overview" ? "/admin" : `/admin?tab=${encodeURIComponent(item.tab)}`);
  };

  return (
    <div className="min-h-screen pw-app-canvas text-foreground flex flex-col antialiased">
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-xs lg:hidden"
          aria-hidden="true"
        />
      )}

      {/* ── SIDEBAR ── */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-card px-4 py-5 transition-transform duration-200 ease-in-out lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-5 flex items-center justify-between px-2">
          <Link to="/admin" className="flex items-center gap-2.5 group">
            <img
              src="/logo.png"
              alt="PayWaka"
              className="h-9 w-9 object-contain shrink-0 group-hover:scale-105 transition-transform"
            />
            <div className="flex flex-col">
              <span className="text-lg font-extrabold tracking-tight text-foreground leading-none">
                Pay<span className="text-brand-400">waka</span>
              </span>
              <span className="text-[10px] font-bold text-brand-400 uppercase tracking-widest mt-0.5">
                Admin Console
              </span>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted lg:hidden"
            aria-label="Close sidebar navigation"
          >
            <X size={18} />
          </button>
        </div>

        {/* Workspace Role Card */}
        <div className="mb-5 rounded-xl border border-border bg-panel p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-tint text-brand-400 border border-brand-400/25 shrink-0">
              <ShieldCheck size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Access Level
              </p>
              <p className="truncate text-xs font-bold text-foreground">
                {adminCtx.adminRoleLabel || "Super Admin"}
              </p>
            </div>
          </div>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 space-y-5 overflow-y-auto pr-1">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-3 mb-1.5">
                {group.label}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    activeNavId === item.id ||
                    (item.to && location.pathname === item.to);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        isActive
                          ? "bg-brand-tint text-brand-400 font-semibold border border-brand-400/25"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon size={15} strokeWidth={isActive ? 2.2 : 1.8} className="shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.count !== undefined && item.count !== null && (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground border border-border">
                          {item.count}
                        </span>
                      )}
                      {item.badge && (
                        <span className="rounded-md bg-brand-tint px-1.5 py-0.5 text-[9px] font-bold text-brand-400 border border-brand-400/25">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Profile & Return to App */}
        <div className="border-t border-border pt-3 mt-4 space-y-2.5">
          <Link
            to="/dashboard"
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <ArrowLeft size={15} />
            <span>Back to User App</span>
          </Link>

          <div className="flex items-center gap-2.5 px-2 pt-2 border-t border-border">
            {resolvedAvatar ? (
              <img
                src={resolvedAvatar}
                alt={resolvedName}
                referrerPolicy="no-referrer"
                className="h-8 w-8 shrink-0 rounded-full object-cover border border-border"
              />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-tint text-[11px] font-bold text-brand-400 border border-brand-400/25">
                {initials}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-foreground">
                {resolvedName}
              </p>
              <p className="truncate text-[10px] text-muted-foreground">
                {resolvedEmail}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* ── MAIN VIEWPORT ── */}
      <div className="lg:pl-64 flex flex-col flex-1 min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-background/85 backdrop-blur-md px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted lg:hidden"
              aria-label="Open sidebar navigation"
            >
              <Menu size={20} />
            </button>
            <img
              src="/logo.png"
              alt="PayWaka"
              className="h-7 w-7 object-contain shrink-0 lg:hidden"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-foreground truncate">
                {title}
              </h1>
              {subtitle && (
                <p className="text-[11px] text-muted-foreground truncate hidden sm:block">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <a
              href="/docs/PayWaka-Admin-Dashboard-Guide.pdf"
              target="_blank"
              rel="noopener noreferrer"
              title="Open PayWaka Admin Stats & Dashboard Guide (PDF)"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted hover:border-brand-400/40 transition-colors"
            >
              <BookOpen size={13} className="text-brand-400" />
              <span className="hidden sm:inline">Metrics Guide</span>
            </a>
            {typeof onRefresh === "function" && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition-colors disabled:opacity-50"
              >
                <RefreshCw size={13} className={refreshing ? "animate-spin text-brand-400" : ""} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {children}
        </main>
      </div>
    </div>
  );
}
