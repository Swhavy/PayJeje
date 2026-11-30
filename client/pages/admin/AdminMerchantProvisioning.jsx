import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Store,
  UserPlus,
  Key,
  Copy,
  Check,
  Building,
  RefreshCw,
  PlusCircle,
  Users,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Sparkles,
  Lock,
  Phone,
  Wallet,
  UserCheck,
} from "lucide-react";
import { auth, db } from "@/firebaseConfig";
import { collection, getDocs, query, where } from "firebase/firestore";
import useCloudfunc from "@/components/useCloudfunc";
import AdminLayout from "@/components/admin/AdminLayout";
import { toast } from "sonner";

export default function AdminMerchantProvisioning() {
  const {
    adminProvisionVendorUser,
    adminLookupMerchantCandidate,
    adminRegisterVendorStore,
  } = useCloudfunc();

  const [activeTab, setActiveTab] = useState("provision-staff"); // "provision-staff" | "register-vendor" | "directory"

  // Vendors List from Firestore
  const [vendorsList, setVendorsList] = useState([]);
  const [isLoadingVendors, setIsLoadingVendors] = useState(true);

  // Staff List from Firestore
  const [staffList, setStaffList] = useState([]);
  const [isLoadingStaff, setIsLoadingStaff] = useState(false);

  // Form: Provision Staff
  const [targetVendorId, setTargetVendorId] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPhone, setStaffPhone] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState("cashier"); // "cashier" | "manager" | "owner"
  const [staffBranch, setStaffBranch] = useState("Main Branch");
  const [showPassword, setShowPassword] = useState(false);
  const [isProvisioning, setIsProvisioning] = useState(false);

  // Live Email Candidate Detection State
  const [emailLookup, setEmailLookup] = useState({
    status: "idle", // "idle" | "checking" | "existing" | "new" | "invalid"
    candidate: null,
    message: "",
  });

  // Generated Handover Slip State
  const [handoverSlip, setHandoverSlip] = useState(null);
  const [copiedSlip, setCopiedSlip] = useState(false);

  // Form: Register Vendor Entity
  const [vendorName, setVendorName] = useState("");
  const [vendorIdInput, setVendorIdInput] = useState("");
  const [vendorBranchesInput, setVendorBranchesInput] = useState("Main Branch");
  const [vendorLogoEmoji, setVendorLogoEmoji] = useState("🍗");
  const [vendorContactEmail, setVendorContactEmail] = useState("");
  const [isCreatingVendor, setIsCreatingVendor] = useState(false);

  const loadVendors = async () => {
    if (!auth.currentUser) {
      setIsLoadingVendors(false);
      return;
    }
    setIsLoadingVendors(true);
    try {
      const snap = await getDocs(collection(db, "meal_vendors"));
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((v) => !v.isTestFixture);
      setVendorsList(list);
      if (list.length > 0 && !targetVendorId) {
        setTargetVendorId(list[0].id);
      } else if (list.length === 0) {
        setTargetVendorId("");
      }
    } catch (err) {
      console.error("Failed to load vendors:", err);
      toast.error("Unable to load registered stores. Please verify your administrator session.");
    } finally {
      setIsLoadingVendors(false);
    }
  };

  const loadStaff = async () => {
    if (!auth.currentUser) {
      setIsLoadingStaff(false);
      return;
    }
    setIsLoadingStaff(true);
    try {
      const [roleSnap, dualSnap] = await Promise.all([
        getDocs(query(collection(db, "users"), where("role", "==", "vendor"))),
        getDocs(query(collection(db, "users"), where("isVendor", "==", true))),
      ]);

      const mergedMap = new Map();
      [...roleSnap.docs, ...dualSnap.docs].forEach((d) => {
        const data = d.data() || {};
        if (!data.isTestFixture) {
          mergedMap.set(d.id, { uid: d.id, ...data });
        }
      });

      setStaffList(Array.from(mergedMap.values()));
    } catch (err) {
      console.error("Failed to load staff list:", err);
    } finally {
      setIsLoadingStaff(false);
    }
  };

  useEffect(() => {
    loadVendors();
    loadStaff();
  }, []);

  // Debounced candidate email lookup to lock password for existing accounts
  useEffect(() => {
    const clean = staffEmail.trim();
    if (!clean || !clean.includes("@") || !clean.includes(".")) {
      setEmailLookup({ status: "idle", candidate: null, message: "" });
      return;
    }

    let cancelled = false;
    setEmailLookup((prev) => ({
      status: "checking",
      candidate: prev.candidate,
      message: "Checking PayWaka user directory...",
    }));

    const timer = setTimeout(async () => {
      try {
        const res = await adminLookupMerchantCandidate({ email: clean });
        if (cancelled) return;

        if (res?.validEmail === false) {
          setEmailLookup({
            status: "invalid",
            candidate: null,
            message: res.message || "Email format or alias is not permitted.",
          });
          return;
        }

        if (res?.exists) {
          setEmailLookup({
            status: "existing",
            candidate: res,
            message: "Existing PayWaka user found — password locked and existing credentials preserved.",
          });
          setStaffPassword("");
          if (res.displayName) {
            setStaffName((prev) => prev || res.displayName);
          }
          if (res.userPhone) {
            setStaffPhone((prev) => prev || res.userPhone);
          }
        } else {
          setEmailLookup({
            status: "new",
            candidate: res,
            message: "New PayWaka user — a customer wallet + merchant account will be created together.",
          });
        }
      } catch (err) {
        if (!cancelled) {
          console.warn("[AdminProvision] Candidate lookup notice:", err?.message || err);
          setEmailLookup({ status: "idle", candidate: null, message: "" });
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [staffEmail]);

  const isExistingCandidate = emailLookup.status === "existing";

  const handleGeneratePassword = () => {
    if (isExistingCandidate) return;
    const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%";
    let pwd = "";
    for (let i = 0; i < 10; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setStaffPassword(pwd);
    toast.success("Generated strong temporary password.");
  };

  const handleProvisionStaff = async (e) => {
    e.preventDefault();
    if (!targetVendorId) {
      toast.error("Please select a vendor store.");
      return;
    }
    if (!staffEmail.trim()) {
      toast.error("Staff login email is required.");
      return;
    }
    if (emailLookup.status === "invalid") {
      toast.error(emailLookup.message || "Please enter a valid primary email address.");
      return;
    }
    if (!isExistingCandidate && (!staffPassword || staffPassword.length < 6)) {
      toast.error("A temporary password (min. 6 characters) is required for new merchant accounts.");
      return;
    }

    setIsProvisioning(true);
    try {
      const res = await adminProvisionVendorUser({
        email: staffEmail.trim().toLowerCase(),
        password: isExistingCandidate ? undefined : staffPassword,
        fullName: staffName.trim() || "Store Staff",
        phone: staffPhone.trim() || undefined,
        targetVendorId,
        vendorRole: staffRole,
        vendorBranch: staffBranch.trim() || "Main Branch",
      });

      const selectedVendor = vendorsList.find((v) => v.id === targetVendorId);
      const storeName = selectedVendor?.name || targetVendorId;
      const portalUrl = `${window.location.origin}/merchant/login`;

      const slip = {
        storeName,
        targetVendorId,
        staffName: res?.cashierName || staffName.trim() || "Store Staff",
        email: res?.email || staffEmail.trim().toLowerCase(),
        password: res?.isExistingUser
          ? "Existing Account Password (Unchanged)"
          : staffPassword,
        isExistingUser: Boolean(res?.isExistingUser),
        walletProvisioned: Boolean(res?.walletProvisioned),
        accountNumber: res?.accountNumber || null,
        role: staffRole.toUpperCase(),
        branch: staffBranch.trim() || "Main Branch",
        portalUrl,
        timestamp: new Date().toLocaleString(),
      };

      setHandoverSlip(slip);
      toast.success(
        res?.isExistingUser
          ? "Merchant permissions synced onto existing PayWaka user account!"
          : "Dual Customer Wallet + Merchant account provisioned successfully!",
      );

      loadStaff();

      setStaffName("");
      setStaffEmail("");
      setStaffPhone("");
      setStaffPassword("");
      setEmailLookup({ status: "idle", candidate: null, message: "" });
    } catch (err) {
      console.error("Staff provisioning failed:", err);
      toast.error(err?.message?.replace(/^FirebaseError:\s*/i, "") || "Failed to provision staff account.");
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleCopySlip = () => {
    if (!handoverSlip) return;
    const text = `
🍔 PayWaka Merchant Access Handover Slip
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Store: ${handoverSlip.storeName} (${handoverSlip.targetVendorId})
Branch: ${handoverSlip.branch}
Role: ${handoverSlip.role}
Operator: ${handoverSlip.staffName}
Account Mode: ${handoverSlip.isExistingUser ? "Synced Existing PayWaka Account" : "New Dual Customer + Merchant Account"}
${handoverSlip.accountNumber ? `Wallet NUBAN: ${handoverSlip.accountNumber}\n` : ""}Login Portal: ${handoverSlip.portalUrl}

Email: ${handoverSlip.email}
Password: ${handoverSlip.password}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚠️ Handover Notice:
Sign in to the Merchant Portal (or Customer App) with these credentials and keep access confidential.
    `.trim();

    navigator.clipboard.writeText(text);
    setCopiedSlip(true);
    toast.success("Handover slip copied to clipboard!");
    setTimeout(() => setCopiedSlip(false), 2500);
  };

  const handleRegisterVendor = async (e) => {
    e.preventDefault();
    if (!vendorName.trim()) {
      toast.error("Store name is required.");
      return;
    }

    const slug = (vendorIdInput.trim() || vendorName.toLowerCase().replace(/[^a-z0-9]+/g, "-")).replace(/(^-|-$)/g, "");
    if (!slug) {
      toast.error("A valid store ID slug is required.");
      return;
    }

    const branches = vendorBranchesInput
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);

    setIsCreatingVendor(true);
    try {
      const res = await adminRegisterVendorStore({
        name: vendorName.trim(),
        slug,
        branches: branches.length > 0 ? branches : ["Main Branch"],
        logoEmoji: vendorLogoEmoji || "🍗",
        contactEmail: vendorContactEmail.trim() || null,
      });

      const createdSlug = res?.vendorId || slug;
      toast.success(`Store '${vendorName.trim()}' registered successfully!`);
      setVendorName("");
      setVendorIdInput("");
      setVendorBranchesInput("Main Branch");
      setVendorContactEmail("");

      await loadVendors();
      setTargetVendorId(createdSlug);
      setActiveTab("provision-staff");
    } catch (err) {
      console.error("Store registration failed:", err);
      toast.error(err.message || "Failed to register store.");
    } finally {
      setIsCreatingVendor(false);
    }
  };

  return (
    <AdminLayout
      title="Merchant Provisioning Terminal"
      subtitle="Sync existing PayWaka users or onboard dual Customer Wallet + Merchant staff accounts"
      activeNavId="Merchants"
      onRefresh={() => {
        loadVendors();
        loadStaff();
      }}
      refreshing={isLoadingVendors || isLoadingStaff}
      headerActions={
        <Link
          to="/merchant/meals"
          className="text-xs font-bold text-brand-400 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted transition"
        >
          <Store className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Merchant Portal</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Segmented Tab Controls */}
        <div className="flex items-center gap-1.5 pw-segmented overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("provision-staff")}
            className={`flex items-center gap-2 px-4 py-2 rounded-pill text-xs font-bold transition whitespace-nowrap ${
              activeTab === "provision-staff"
                ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>Provision Staff Account</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("register-vendor")}
            className={`flex items-center gap-2 px-4 py-2 rounded-pill text-xs font-bold transition whitespace-nowrap ${
              activeTab === "register-vendor"
                ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
            }`}
          >
            <Building className="w-4 h-4" />
            <span>Register Store Entity</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("directory")}
            className={`flex items-center gap-2 px-4 py-2 rounded-pill text-xs font-bold transition whitespace-nowrap ${
              activeTab === "directory"
                ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Active Staff Directory ({staffList.length})</span>
          </button>
        </div>

        {/* =========================================================================
            TAB 1: PROVISION STAFF ACCOUNT (REACTIVE EXISTING-USER SYNC & DUAL ONBOARDING)
            ========================================================================= */}
        {activeTab === "provision-staff" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Form Column */}
            <div className="lg:col-span-7 pw-glass-hero p-6 sm:p-7 space-y-5">
              <div>
                <h2 className="pw-section-title flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-brand-400" />
                  <span>Provision or Sync Staff Operator</span>
                </h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Enter an email to automatically detect existing PayWaka users (preserving their password &amp; wallet) or onboard new dual-role users with a wallet.
                </p>
              </div>

              <form onSubmit={handleProvisionStaff} className="space-y-4">
                {/* Store Selection */}
                <div className="space-y-1.5">
                  <label className="pw-label block">Assign to Store / Restaurant</label>
                  {isLoadingVendors ? (
                    <div className="py-2.5 px-3 pw-panel text-xs text-muted-foreground">
                      Loading registered stores...
                    </div>
                  ) : vendorsList.length === 0 ? (
                    <div className="p-4 pw-panel border-brand-400/25 space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <Building className="w-4 h-4 text-brand-400 shrink-0 mt-0.5" />
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          No stores onboarded yet. Register your first store entity before provisioning staff credentials.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab("register-vendor")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-pill bg-brand-tint hover:brightness-110 text-brand-400 border border-brand-400/30 text-xs font-bold transition"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>Register Store Entity</span>
                      </button>
                    </div>
                  ) : (
                    <select
                      value={targetVendorId}
                      onChange={(e) => setTargetVendorId(e.target.value)}
                      className="pw-input"
                    >
                      {vendorsList.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.logoEmoji || "🍗"} {v.name} ({v.id})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Email Address + Live Account Detection */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="pw-label block">Staff Login Email</label>
                    {emailLookup.status === "checking" && (
                      <span className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                        <RefreshCw className="w-3 h-3 animate-spin" />
                        Checking database...
                      </span>
                    )}
                    {isExistingCandidate && (
                      <span className="pw-chip-brand text-[10px]">
                        <UserCheck className="w-3 h-3" />
                        Existing User
                      </span>
                    )}
                    {emailLookup.status === "new" && (
                      <span className="pw-chip text-[10px]">
                        New Dual Account + Wallet
                      </span>
                    )}
                  </div>
                  <input
                    type="email"
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    placeholder="tunde.vi@merchant.com"
                    required
                    className="pw-input"
                  />

                  {emailLookup.status === "invalid" && (
                    <div className="p-2.5 rounded-panel bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{emailLookup.message}</span>
                    </div>
                  )}

                  {isExistingCandidate && emailLookup.candidate && (
                    <div className="p-3 rounded-panel bg-brand-tint/80 border border-brand-400/30 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-brand-400 flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4" />
                          Existing PayWaka Account Detected
                        </span>
                        {emailLookup.candidate.hasWallet && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-400">
                            <Wallet className="w-3 h-3" />
                            Wallet Active
                          </span>
                        )}
                      </div>
                      <p className="text-foreground/85 leading-relaxed">
                        Password entry is locked. Syncing will preserve{" "}
                        <strong>{emailLookup.candidate.displayName || emailLookup.candidate.email}</strong>&apos;s
                        existing password and wallet while granting{" "}
                        <strong className="uppercase">{staffRole}</strong> access to{" "}
                        <strong>{targetVendorId}</strong>.
                      </p>
                    </div>
                  )}
                </div>

                {/* Staff Name & Role */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="pw-label block">Staff Full Name</label>
                    <input
                      type="text"
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder="e.g. Tunde Adebayo"
                      required
                      className="pw-input"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="pw-label block">Assigned Role</label>
                    <select
                      value={staffRole}
                      onChange={(e) => setStaffRole(e.target.value)}
                      className="pw-input"
                    >
                      <option value="cashier">Cashier (POS Checkout &amp; Metrics View)</option>
                      <option value="manager">Store Manager (POS + Campaign Pause/Resume)</option>
                      <option value="owner">Store Owner (Full Control + Top-Ups + Campaigns)</option>
                    </select>
                  </div>
                </div>

                {/* Phone & Branch */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="pw-label block">
                      Phone Number {isExistingCandidate ? "(Synced)" : "(For Customer Wallet)"}
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="tel"
                        value={staffPhone}
                        onChange={(e) => setStaffPhone(e.target.value)}
                        placeholder="08012345678"
                        required={!isExistingCandidate}
                        className="pw-input pl-10"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="pw-label block">Assigned Store Branch</label>
                    <input
                      type="text"
                      value={staffBranch}
                      onChange={(e) => setStaffBranch(e.target.value)}
                      placeholder="e.g. Main Branch"
                      required
                      className="pw-input"
                    />
                  </div>
                </div>

                {/* Password Field — Blocked & Locked when Existing User is detected */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="pw-label block">Temporary Password</label>
                    {!isExistingCandidate ? (
                      <button
                        type="button"
                        onClick={handleGeneratePassword}
                        className="text-[11px] font-bold text-brand-400 hover:underline flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Auto-Generate Password</span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-bold text-brand-400 flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        <span>Existing User — Password Preserved</span>
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      value={isExistingCandidate ? "" : staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                      placeholder={
                        isExistingCandidate
                          ? "Blocked — Existing PayWaka user keeps their current password"
                          : "Min. 6 characters"
                      }
                      disabled={isExistingCandidate}
                      required={!isExistingCandidate}
                      className="pw-input pr-10 font-mono"
                    />
                    {!isExistingCandidate ? (
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    ) : (
                      <Lock className="w-4 h-4 text-brand-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    )}
                  </div>
                </div>

                {/* Submit CTA */}
                <button
                  type="submit"
                  disabled={
                    isProvisioning ||
                    vendorsList.length === 0 ||
                    emailLookup.status === "invalid" ||
                    emailLookup.status === "checking"
                  }
                  className="w-full py-3 rounded-pill bg-brand-500 hover:brightness-110 text-brand-500-foreground font-black text-xs transition shadow-sm active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
                >
                  {isProvisioning ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>
                        {isExistingCandidate
                          ? "Reconciling Merchant Credentials..."
                          : "Creating Wallet & Merchant Credentials..."}
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {isExistingCandidate
                          ? "Sync Merchant Access to Existing User"
                          : "Create Customer Wallet & Merchant Access"}
                      </span>
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Handover Slip Column */}
            <div className="lg:col-span-5 space-y-4">
              <div className="pw-card p-6 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-border">
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Key className="w-4 h-4 text-brand-400" />
                    <span>Operator Handover Slip</span>
                  </h3>
                  {handoverSlip && (
                    <button
                      type="button"
                      onClick={handleCopySlip}
                      className="flex items-center gap-1.5 px-3 py-1 rounded-pill bg-brand-tint text-brand-400 border border-brand-400/30 text-xs font-bold transition"
                    >
                      {copiedSlip ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedSlip ? "Copied!" : "Copy Slip"}</span>
                    </button>
                  )}
                </div>

                {handoverSlip ? (
                  <div className="space-y-4 font-mono text-xs">
                    <div className="p-4 pw-panel space-y-2 text-muted-foreground">
                      <div className="flex justify-between border-b border-border pb-2 text-foreground font-bold">
                        <span>Store</span>
                        <span>{handoverSlip.storeName}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Account Mode</span>
                        <span className="text-brand-400 font-bold">
                          {handoverSlip.isExistingUser ? "Synced Existing" : "New Dual Account"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Branch</span>
                        <span className="text-foreground">{handoverSlip.branch}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Role</span>
                        <span className="text-brand-400 font-bold">{handoverSlip.role}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Staff Name</span>
                        <span className="text-foreground">{handoverSlip.staffName}</span>
                      </div>
                      {handoverSlip.accountNumber && (
                        <div className="flex justify-between">
                          <span>Wallet NUBAN</span>
                          <span className="text-foreground font-bold">{handoverSlip.accountNumber}</span>
                        </div>
                      )}
                      <div className="flex justify-between pt-2 border-t border-border">
                        <span>Email</span>
                        <span className="text-foreground">{handoverSlip.email}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>Password</span>
                        <span className="text-brand-400 font-bold text-right">{handoverSlip.password}</span>
                      </div>
                      <div className="pt-2 border-t border-border text-[11px] break-all">
                        <span className="block mb-0.5">Login Portal</span>
                        <span className="text-brand-400">{handoverSlip.portalUrl}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleCopySlip}
                      className="w-full py-2.5 rounded-pill pw-panel hover:bg-muted/80 text-foreground text-xs font-bold transition flex items-center justify-center gap-2"
                    >
                      <Copy className="w-4 h-4 text-brand-400" />
                      <span>{copiedSlip ? "Handover Text Copied!" : "Copy Slip for WhatsApp / Email"}</span>
                    </button>
                  </div>
                ) : (
                  <div className="py-12 px-4 text-center space-y-2 text-muted-foreground">
                    <Key className="w-8 h-8 mx-auto opacity-50" />
                    <p className="text-xs">
                      No credentials generated yet. Fill the provisioning form to sync an existing account or create a dual customer wallet &amp; merchant profile.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =========================================================================
            TAB 2: REGISTER STORE ENTITY
            ========================================================================= */}
        {activeTab === "register-vendor" && (
          <div className="max-w-2xl pw-glass-hero p-6 sm:p-7 space-y-5">
            <div>
              <h2 className="pw-section-title flex items-center gap-2">
                <Building className="w-5 h-5 text-brand-400" />
                <span>Register Store Entity (meal_vendors)</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Creates the business entity profile in Firestore that multiple staff members can belong to.
              </p>
            </div>

            <form onSubmit={handleRegisterVendor} className="space-y-4">
              <div className="space-y-1.5">
                <label className="pw-label block">Store / Restaurant Name</label>
                <input
                  type="text"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  placeholder="e.g. Chicken Republic"
                  required
                  className="pw-input"
                />
              </div>

              <div className="space-y-1.5">
                <label className="pw-label block">
                  Unique Store ID / Slug (Leave empty to auto-generate from name)
                </label>
                <input
                  type="text"
                  value={vendorIdInput}
                  onChange={(e) => setVendorIdInput(e.target.value)}
                  placeholder="e.g. chicken-republic-vi"
                  className="pw-input font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="pw-label block">Store Branches (Comma-separated)</label>
                <input
                  type="text"
                  value={vendorBranchesInput}
                  onChange={(e) => setVendorBranchesInput(e.target.value)}
                  placeholder="Main Branch, Victoria Island, Lekki"
                  required
                  className="pw-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="pw-label block">Logo Emoji</label>
                  <input
                    type="text"
                    value={vendorLogoEmoji}
                    onChange={(e) => setVendorLogoEmoji(e.target.value)}
                    placeholder="🍗"
                    className="pw-input"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="pw-label block">Official Contact Email</label>
                  <input
                    type="email"
                    value={vendorContactEmail}
                    onChange={(e) => setVendorContactEmail(e.target.value)}
                    placeholder="ops@chickenrepublic.com"
                    className="pw-input"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isCreatingVendor}
                className="w-full py-3 rounded-pill bg-brand-500 hover:brightness-110 text-brand-500-foreground font-black text-xs transition shadow-sm active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
              >
                {isCreatingVendor ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Registering Store Entity...</span>
                  </>
                ) : (
                  <>
                    <PlusCircle className="w-4 h-4" />
                    <span>Save Store Entity</span>
                  </>
                )}
              </button>
            </form>
          </div>
        )}

        {/* =========================================================================
            TAB 3: ACTIVE STAFF DIRECTORY
            ========================================================================= */}
        {activeTab === "directory" && (
          <div className="pw-glass-hero p-6 sm:p-7 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <h2 className="pw-section-title flex items-center gap-2">
                  <Users className="w-5 h-5 text-brand-400" />
                  <span>Provisioned Merchant Staff</span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Accounts configured with merchant access across the platform.
                </p>
              </div>

              <button
                type="button"
                onClick={loadStaff}
                disabled={isLoadingStaff}
                className="p-2 rounded-panel pw-panel hover:bg-muted/80 text-muted-foreground hover:text-foreground transition"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingStaff ? "animate-spin text-brand-400" : ""}`} />
              </button>
            </div>

            {isLoadingStaff ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                Loading staff accounts...
              </div>
            ) : staffList.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                No provisioned staff accounts found. Use the Provision tab to create your first operator account.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {staffList.map((s) => (
                  <div
                    key={s.uid}
                    className="p-4 pw-panel flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <strong className="text-foreground font-bold">
                          {s.cashierName || s.userName || "Operator"}
                        </strong>
                        <span className="pw-chip-brand text-[10px] font-bold uppercase">
                          {s.vendorRole || "cashier"}
                        </span>
                        {(s.accountNumber || s.accountReference) && (
                          <span className="pw-chip text-[10px]">Wallet Active</span>
                        )}
                      </div>
                      <p className="text-muted-foreground text-[11px]">{s.userEmail}</p>
                      <p className="text-muted-foreground text-[11px]">
                        Store: <span className="text-foreground font-semibold">{s.vendorId}</span> • {s.vendorBranch}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
