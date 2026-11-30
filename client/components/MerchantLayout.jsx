import { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import {
  Store,
  ScanLine,
  LayoutDashboard,
  ShieldCheck,
  ArrowUpRight,
  AlertCircle,
  Building,
  LogOut,
  Sun,
  Moon,
} from "lucide-react";
import { auth, db } from "@/firebaseConfig";
import { doc, onSnapshot } from "firebase/firestore";
import { addUserCred } from "@/Features/userSlice";
import { useTheme } from "@/components/ThemeProvider";
import PaywakaLoader from "@/components/ui/PaywakaLoader";

/**
 * MerchantLayout - Standalone PayWaka 3A Obsidian Emerald / Pearl Merchant Experience Shell
 *
 * Provides an isolated, theme-adaptive merchant workspace:
 * - Light Mode (Frosted Pearl & Deep Forest Emerald) & Dark Mode (Obsidian Emerald Glass)
 * - Compact canonical PayWaka brand lockup with live theme switcher
 * - Dedicated navigation between Campaigns & Budget and Cashier POS
 */
export default function MerchantLayout({
  children = null,
  activeTab = null,
  vendorInfo = null,
  isLoading = false,
  errorMsg = null,
  actions = null,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { theme, setTheme } = useTheme();
  const pathname = location.pathname;

  const reduxUser = useSelector((state) => state.user?.user || {});
  const currentUid = reduxUser?.uid || auth.currentUser?.uid;

  const [vendorRole, setVendorRole] = useState(reduxUser?.vendorRole || "cashier");
  const [vendorBranch, setVendorBranch] = useState(reduxUser?.vendorBranch || "");
  const [isAdmin, setIsAdmin] = useState(reduxUser?.role === "admin" || reduxUser?.isAdmin === true);

  useEffect(() => {
    let unSub = null;
    if (currentUid) {
      const userRef = doc(db, "users", currentUid);
      unSub = onSnapshot(userRef, (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const r = d.role || "user";
          const adminFlag = r === "admin" || d.isAdmin === true;
          setIsAdmin(adminFlag);
          setVendorRole(d.vendorRole || "cashier");
          setVendorBranch(d.vendorBranch || "");
        }
      });
    }
    return () => {
      if (unSub) unSub();
    };
  }, [currentUid]);

  const handleSignOut = async () => {
    try {
      await auth.signOut();
      dispatch(addUserCred({ uid: null, role: null, vendorId: null, vendorRole: null }));
      navigate("/merchant/login", { replace: true });
    } catch (err) {
      console.error("Sign out error:", err);
    }
  };

  const currentTab =
    activeTab ||
    (pathname.startsWith("/merchant/meals")
      ? "dashboard"
      : pathname.startsWith("/merchant/terminal") || pathname.startsWith("/services/meals/terminal")
        ? "terminal"
        : null);

  const storeName = vendorInfo?.name || "Merchant Portal";
  const branchName = vendorInfo?.branch || vendorBranch || "Store Counter";

  return (
    <div className="min-h-screen pw-app-canvas text-foreground flex flex-col font-sans selection:bg-brand-500/30">
      {/* =========================================================================
          TOP MERCHANT APP BAR (DESKTOP & TABLET)
          ========================================================================= */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-2xl px-4 sm:px-6 py-2.5 sm:py-3 transition-colors pt-safe">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
          {/* Canonical Brand Lockup & Store Context (Store context shown on desktop to avoid mobile duplication/crowding) */}
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/merchant/meals" className="flex items-center gap-2 flex-shrink-0">
              <img
                src="/logo.png"
                alt="PayWaka"
                className="h-8 w-8 sm:h-9 sm:w-9 object-contain shrink-0"
              />
              <span className="text-lg font-extrabold tracking-tight text-foreground">
                Pay<span className="text-brand-400">waka</span>
              </span>
            </Link>

            <div className="h-7 w-px bg-border hidden lg:block flex-shrink-0" />

            <div className="hidden lg:block min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="pw-chip-brand text-[10px] font-black uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-400 animate-pulse" />
                  Merchant POS
                </span>
              </div>
              <p className="text-xs text-muted-foreground truncate flex items-center gap-1.5 mt-0.5">
                <Building className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                <span className="font-semibold text-foreground">{storeName}</span>
                <span className="opacity-50">•</span>
                <span>{branchName}</span>
              </p>
            </div>
          </div>

          {/* Central Merchant Navigation Pills */}
          <nav
            aria-label="Merchant Navigation"
            className="hidden md:flex items-center pw-segmented gap-1"
          >
            <Link
              to="/merchant/meals"
              className={`flex items-center gap-2 px-4 py-1.5 rounded-pill text-xs font-bold transition-all duration-200 ${
                currentTab === "dashboard"
                  ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Campaigns &amp; Budget</span>
            </Link>

            <Link
              to="/merchant/terminal"
              className={`flex items-center gap-2 px-4 py-1.5 rounded-pill text-xs font-bold transition-all duration-200 ${
                currentTab === "terminal"
                  ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Cashier POS</span>
            </Link>
          </nav>

          {/* Right Role Pill, Theme Toggle, Actions & Exit Link */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            {actions}

            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="p-2 rounded-panel pw-panel hover:bg-muted/80 text-muted-foreground hover:text-foreground transition"
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label="Toggle theme"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-panel pw-panel text-xs font-semibold text-muted-foreground">
              <ShieldCheck className="w-3.5 h-3.5 text-brand-400" />
              <span>
                Role:{" "}
                <strong className="text-foreground capitalize font-bold">
                  {isAdmin ? "Admin" : vendorRole}
                </strong>
              </span>
            </div>

            <Link
              to="/services/meals"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-panel pw-panel hover:bg-muted/80 text-foreground text-xs font-semibold transition group"
              title="Return to PayWaka Customer App"
              aria-label="Customer App"
            >
              <Store className="w-3.5 h-3.5 text-brand-400 transition-colors" />
              <span className="hidden sm:inline">Customer App</span>
              <ArrowUpRight className="w-3 h-3 text-muted-foreground group-hover:text-foreground" />
            </Link>

            <button
              type="button"
              onClick={handleSignOut}
              className="hidden md:inline-flex p-2 rounded-panel pw-panel hover:bg-destructive/10 hover:border-destructive/30 text-muted-foreground hover:text-destructive transition"
              title="Sign Out of Merchant Terminal"
              aria-label="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* =========================================================================
          MAIN WORKSPACE CONTENT AREA
          ========================================================================= */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-28 sm:pb-12">
        {errorMsg && (
          <div className="mb-6 p-4 rounded-2xl bg-destructive/10 border border-destructive/30 flex items-start gap-3 text-destructive text-sm shadow-sm">
            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Merchant Alert</p>
              <p className="text-xs opacity-90 mt-0.5">{errorMsg}</p>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="min-h-[50vh] flex flex-col items-center justify-center">
            <PaywakaLoader
              variant="inline"
              size="md"
              label="Connecting to Merchant Portal..."
              sublabel="Retrieving authoritative records and terminal session"
            />
          </div>
        ) : (
          children
        )}
      </main>

      {/* =========================================================================
          MOBILE DEDICATED MERCHANT BOTTOM NAVIGATION BAR
          ========================================================================= */}
      <nav
        aria-label="Mobile Merchant Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/92 backdrop-blur-2xl border-t border-border px-4 py-2 flex items-center justify-around shadow-sheet pb-safe"
      >
        <Link
          to="/merchant/meals"
          className={`flex flex-col items-center gap-1 py-1 px-4 rounded-xl text-[11px] font-bold transition-all ${
            currentTab === "dashboard" ? "text-brand-400" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <div
            className={`p-1.5 rounded-lg ${
              currentTab === "dashboard" ? "bg-brand-tint text-brand-400" : "text-muted-foreground"
            }`}
          >
            <LayoutDashboard className="w-4 h-4" />
          </div>
          <span>Campaigns</span>
        </Link>

        <Link
          to="/merchant/terminal"
          className={`flex flex-col items-center gap-1 py-1 px-4 rounded-xl text-[11px] font-bold transition-all ${
            currentTab === "terminal" ? "text-brand-400" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <div
            className={`p-1.5 rounded-lg ${
              currentTab === "terminal" ? "bg-brand-tint text-brand-400" : "text-muted-foreground"
            }`}
          >
            <ScanLine className="w-4 h-4" />
          </div>
          <span>Cashier POS</span>
        </Link>

        <button
          type="button"
          onClick={handleSignOut}
          className="flex flex-col items-center gap-1 py-1 px-4 rounded-xl text-[11px] font-bold text-muted-foreground hover:text-destructive transition-all"
        >
          <div className="p-1.5 rounded-lg">
            <LogOut className="w-4 h-4" />
          </div>
          <span>Sign Out</span>
        </button>
      </nav>
    </div>
  );
}
