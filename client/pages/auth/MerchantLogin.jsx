import { useState } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { useDispatch } from "react-redux";
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  ArrowRight,
  Loader2,
  AlertCircle,
  Building,
  Sun,
  Moon,
} from "lucide-react";
import { auth, db } from "@/firebaseConfig";
import { doc, getDoc } from "firebase/firestore";
import {
  signInWithEmailAndPassword,
  setPersistence,
  browserLocalPersistence,
} from "firebase/auth";
import { addUserCred } from "@/Features/userSlice";
import { useTheme } from "@/components/ThemeProvider";
import { toast } from "sonner";

export default function MerchantLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { theme, setTheme } = useTheme();

  const [email, setEmail] = useState(location.state?.prefillEmail || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [resetBanner, setResetBanner] = useState(
    Boolean(location.state?.passwordResetSuccess),
  );

  const fromLocation = location.state?.from?.pathname || null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMsg("Please enter both email and password.");
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      await setPersistence(auth, browserLocalPersistence);
      const userCredential = await signInWithEmailAndPassword(
        auth,
        email.trim().toLowerCase(),
        password,
      );
      const user = userCredential.user;

      const userDocRef = doc(db, "users", user.uid);
      const userSnap = await getDoc(userDocRef);

      if (!userSnap.exists()) {
        await auth.signOut();
        throw new Error("Merchant profile not found. Contact administrator.");
      }

      const userData = userSnap.data() || {};
      const isVendor = userData.role === "vendor" || userData.isVendor === true;
      const isAdmin = userData.role === "admin" || userData.isAdmin === true;

      if (!isVendor && !isAdmin) {
        await auth.signOut();
        const msg =
          "Access Restricted: This account does not possess merchant privileges. Customer accounts cannot access merchant operations.";
        setErrorMsg(msg);
        toast.error(msg);
        setIsLoading(false);
        return;
      }

      const effectiveRole = userData.vendorRole || (isAdmin ? "owner" : "cashier");
      const branchName = userData.vendorBranch || "Main Branch";
      const cashierName =
        userData.cashierName || userData.userName || user.displayName || "Operator";

      dispatch(
        addUserCred({
          uid: user.uid,
          userEmail: user.email,
          userName: userData.userName || cashierName,
          cashierName,
          role: userData.role || (isAdmin ? "admin" : "vendor"),
          isVendor: true,
          vendorId: userData.vendorId || null,
          vendorRole: effectiveRole,
          vendorBranch: branchName,
          isAdmin,
        }),
      );

      toast.success(`Welcome, ${cashierName}!`, {
        description: `Logged in as ${effectiveRole.toUpperCase()} • ${branchName}`,
      });

      if (fromLocation && fromLocation !== "/merchant/login") {
        navigate(fromLocation, { replace: true });
      } else if (effectiveRole === "cashier") {
        navigate("/merchant/terminal", { replace: true });
      } else {
        navigate("/merchant/meals", { replace: true });
      }
    } catch (err) {
      console.error("Merchant login failed:", err);
      let friendly = "Failed to sign in. Please verify your credentials.";
      if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") {
        friendly = "Invalid email or password. Please recheck your credentials.";
      } else if (err.code === "auth/user-not-found") {
        friendly = "No merchant account found with this email.";
      } else if (err.code === "auth/too-many-requests") {
        friendly = "Access temporarily disabled due to too many failed attempts. Try again later.";
      } else if (err.message) {
        friendly = err.message.replace("Firebase: ", "");
      }
      setErrorMsg(friendly);
      toast.error(friendly);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen pw-app-canvas text-foreground flex flex-col justify-between font-sans selection:bg-brand-500/30">
      {/* Top On-Brand Header */}
      <header className="relative z-10 px-4 sm:px-6 py-4 flex items-center justify-between border-b border-border/70 bg-background/80 backdrop-blur-2xl pt-safe">
        <div className="flex items-center gap-3">
          <Link to="/" className="flex items-center gap-2 shrink-0">
            <img
              src="/logo.png"
              alt="PayWaka"
              className="h-8 w-8 sm:h-9 sm:w-9 object-contain shrink-0"
            />
            <span className="text-lg font-extrabold tracking-tight text-foreground">
              Pay<span className="text-brand-400">waka</span>
            </span>
          </Link>
          <div className="h-7 w-px bg-border hidden sm:block shrink-0" />
          <div className="hidden sm:block">
            <span className="pw-chip-brand text-[10px] font-black uppercase tracking-wider">
              Merchant Portal
            </span>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Cashier POS &amp; Merchant Management
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="p-2 rounded-panel pw-panel hover:bg-muted/80 text-muted-foreground hover:text-foreground transition"
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <Link
            to="/services/meals"
            className="text-xs font-semibold text-foreground flex items-center gap-1.5 px-3 py-2 rounded-panel pw-panel hover:bg-muted/80 transition"
          >
            <span>Customer App</span>
            <ArrowRight className="w-3.5 h-3.5 text-brand-400" />
          </Link>
        </div>
      </header>

      {/* Main Login Card Area */}
      <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md pw-glass-hero p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="pw-chip-brand mx-auto">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Authorized Operators Only</span>
            </div>
            <h1 className="pw-page-title text-foreground">
              Merchant &amp; POS Sign-In
            </h1>
            <p className="text-xs text-muted-foreground">
              Access your counter checkout terminal and meal marketing dashboard.
            </p>
          </div>

          {resetBanner && (
            <div className="p-3 rounded-panel bg-brand-tint border border-brand-400/30 flex items-center justify-between gap-2 text-xs text-brand-400">
              <span className="font-semibold">
                Password updated. Sign in to your terminal with your new password.
              </span>
              <button
                type="button"
                onClick={() => setResetBanner(false)}
                className="text-muted-foreground hover:text-foreground font-bold"
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              data-testid="merchant-login-error"
              className="p-3.5 rounded-panel bg-destructive/10 border border-destructive/30 flex items-start gap-2.5 text-xs text-destructive animate-fadeIn"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{errorMsg}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="pw-label block">Staff Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="cashier.vi@merchant.com"
                  autoComplete="email"
                  required
                  disabled={isLoading}
                  className="pw-input pl-10 pr-4"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="pw-label block">Password</label>
                <Link
                  to={
                    email.trim()
                      ? `/auth/forgot-password?portal=merchant&email=${encodeURIComponent(email.trim())}`
                      : "/auth/forgot-password?portal=merchant"
                  }
                  state={{ email: email.trim(), portal: "merchant" }}
                  className="text-[11px] font-semibold text-brand-400 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  autoComplete="current-password"
                  required
                  disabled={isLoading}
                  className="pw-input pl-10 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
                  tabIndex={-1}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 rounded-pill bg-brand-500 hover:brightness-110 text-brand-500-foreground font-black text-xs transition shadow-sm active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Authenticating Operator...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Terminal</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="p-3.5 pw-panel flex items-start gap-3">
            <Building className="w-4 h-4 text-brand-400 shrink-0 mt-0.5" />
            <div className="text-[11px] text-muted-foreground leading-relaxed">
              <strong className="text-foreground block font-semibold">
                Account Provisioning Notice
              </strong>
              Merchant and cashier credentials are provisioned by PayWaka Administration. Existing PayWaka users can sign in with their regular account password once granted merchant access.
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 py-4 text-center text-xs text-muted-foreground border-t border-border/60">
        PayWaka Merchant POS &amp; Marketing Infrastructure &copy; {new Date().getFullYear()}
      </footer>
    </div>
  );
}
