import React, { useEffect, useState, useMemo } from "react";
import AdminLayout from "@/components/admin/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  RefreshCw,
  Sparkles,
  ShieldCheck,
  TrendingUp,
  Percent,
  Sliders,
  Save,
  Zap,
  Search,
  AlertCircle,
  Clock,
  Tv,
  Wifi,
} from "lucide-react";
import useCloudfunc from "@/components/useCloudfunc";
import { toast } from "sonner";
import {
  DEFAULT_DATA_PRICING_CONFIG,
  DEFAULT_DATA_PROFIT_CASHBACK_RATE,
  MAX_DATA_PROFIT_CASHBACK_RATE,
  calculateDataPlanPricing,
  clampDataProfitCashbackRate,
  normalizeDataPricingConfig,
} from "@shared/billPricingEngine";

export function computePlanPricingClient(plan, config) {
  return calculateDataPlanPricing(
    plan.costPrice,
    plan.network,
    plan.competitorPrice,
    plan.customDisplayPrice,
    plan.overrideMode || "AUTOMATIC",
    config,
  );
}

export default function AdminDataPricing() {
  const {
    adminGetPricingConfig,
    adminSyncClubKonnect,
    adminUpdatePricingConfig,
    adminUpdatePlanPrice,
    adminUpdateCablePackagePrice,
    adminSeedPricingFromExcel,
  } = useCloudfunc();

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [savingRowId, setSavingRowId] = useState(null);

  const [catalogView, setCatalogView] = useState("data"); // "data" | "cable"
  const [activeNetwork, setActiveNetwork] = useState("MTN");
  const [activeCableProvider, setActiveCableProvider] = useState("DSTV");
  const [searchQuery, setSearchQuery] = useState("");
  const [syncMeta, setSyncMeta] = useState({
    lastSyncedAtIso: null,
    catalogVersion: null,
    syncIntervalHours: 3,
    liveProviderMetadata: null,
  });
  const [cablePackages, setCablePackages] = useState([]);
  const [config, setConfig] = useState(DEFAULT_DATA_PRICING_CONFIG);

  const [plans, setPlans] = useState([]);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [editGlobalConfig, setEditGlobalConfig] = useState(DEFAULT_DATA_PRICING_CONFIG);

  const loadPricingData = async () => {
    setLoading(true);
    try {
      console.log("📡 [AdminDataPricing] Fetching pricing config & plans...");
      const res = await adminGetPricingConfig();
      if (res?.status === "success") {
        if (res.config) {
          const normalized = normalizeDataPricingConfig(res.config);
          setConfig(normalized);
          setEditGlobalConfig(normalized);
        }
        if (Array.isArray(res.plans)) {
          console.log(`✅ [AdminDataPricing] Loaded ${res.plans.length} plans successfully.`);
          setPlans(res.plans);
        }
        if (Array.isArray(res.cablePackages)) {
          setCablePackages(res.cablePackages);
        }
        setSyncMeta({
          lastSyncedAtIso: res.lastSyncedAtIso || null,
          catalogVersion: res.catalogVersion || null,
          syncIntervalHours: res.syncIntervalHours || 3,
          liveProviderMetadata: res.liveProviderMetadata || null,
        });
      } else {
        const errorMsg = res?.message || "Failed to load pricing configuration.";
        console.error("❌ [AdminDataPricing] Non-success response:", res);
        toast.error(`Pricing Load Failed: ${errorMsg}`);
      }
    } catch (err) {
      console.error("❌ [AdminDataPricing] Error loading pricing data:", err);
      const errMsg =
        err?.details?.message ||
        err?.message ||
        err?.customData?.message ||
        "Error loading pricing dashboard.";
      toast.error(`Load Error: ${errMsg}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPricingData();
  }, []);

  const handleSyncClubKonnect = async () => {
    setSyncing(true);
    try {
      console.log("📡 [AdminDataPricing] Requesting ClubKonnect cost sync...");
      const res = await adminSyncClubKonnect();
      if (res?.status === "success") {
        toast.success(res.message || "Successfully synced data plans from ClubKonnect!");
        await loadPricingData();
      } else {
        const errorMsg = res?.message || "ClubKonnect sync failed.";
        console.error("❌ [AdminDataPricing] Sync non-success response:", res);
        toast.error(`Sync Failed: ${errorMsg}`);
      }
    } catch (err) {
      console.error("❌ [AdminDataPricing] Error syncing ClubKonnect:", err);
      const errMsg =
        err?.details?.message ||
        err?.message ||
        err?.customData?.message ||
        "Sync request failed.";
      toast.error(`Sync Failed: ${errMsg}`);
    } finally {
      setSyncing(false);
    }
  };

  const handleSeedExcel = async () => {
    setSeeding(true);
    try {
      console.log("📡 [AdminDataPricing] Seeding Excel pricing model...");
      const res = await adminSeedPricingFromExcel();
      if (res?.status === "success") {
        toast.success(res.message || "Baseline Excel pricing model seeded!");
        await loadPricingData();
      } else {
        const errorMsg = res?.message || "Seeding failed.";
        console.error("❌ [AdminDataPricing] Seeding non-success response:", res);
        toast.error(`Seeding Failed: ${errorMsg}`);
      }
    } catch (err) {
      console.error("❌ [AdminDataPricing] Error seeding Excel:", err);
      const errMsg =
        err?.details?.message ||
        err?.message ||
        err?.customData?.message ||
        "Seeding request failed.";
      toast.error(`Seeding Failed: ${errMsg}`);
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveGlobalConfig = async () => {
    setSavingGlobal(true);
    try {
      console.log("📡 [AdminDataPricing] Saving global configuration...", editGlobalConfig);
      const res = await adminUpdatePricingConfig(editGlobalConfig);
      if (res?.status === "success") {
        toast.success("Global pricing parameters updated!");
        setConfig(editGlobalConfig);
        setIsConfigModalOpen(false);
        await loadPricingData();
      } else {
        const errorMsg = res?.message || "Failed to update global settings.";
        console.error("❌ [AdminDataPricing] Update config non-success:", res);
        toast.error(`Update Failed: ${errorMsg}`);
      }
    } catch (err) {
      console.error("❌ [AdminDataPricing] Error updating global config:", err);
      const errMsg =
        err?.details?.message ||
        err?.message ||
        err?.customData?.message ||
        "Failed to update global settings.";
      toast.error(`Update Failed: ${errMsg}`);
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleUpdatePlan = async (plan) => {
    setSavingRowId(plan.id);
    try {
      console.log(`📡 [AdminDataPricing] Updating plan ${plan.id}...`, plan);
      const res = await adminUpdatePlanPrice({
        docId: plan.id,
        competitorPrice: plan.competitorPrice,
        customDisplayPrice: plan.customDisplayPrice,
        overrideMode: plan.overrideMode,
        isActive: plan.isActive !== undefined ? plan.isActive : true,
      });

      if (res?.status === "success") {
        toast.success(`Updated pricing for ${plan.planName}`);
        setPlans((prev) =>
          prev.map((p) => (p.id === plan.id ? { ...p, _dirty: false } : p))
        );
        await loadPricingData();
      } else {
        const errorMsg = res?.message || "Failed to update plan.";
        console.error("❌ [AdminDataPricing] Update plan non-success:", res);
        toast.error(`Plan Update Failed: ${errorMsg}`);
      }
    } catch (err) {
      console.error("❌ [AdminDataPricing] Error updating plan:", err);
      const errMsg =
        err?.details?.message ||
        err?.message ||
        err?.customData?.message ||
        "Plan update failed.";
      toast.error(`Update Failed: ${errMsg}`);
    } finally {
      setSavingRowId(null);
    }
  };

  const handleFieldChange = (docId, field, value) => {
    setPlans((prev) =>
      prev.map((p) => {
        if (p.id === docId) {
          const updated = { ...p, [field]: value };

          if (field === "customDisplayPrice") {
            if (value !== "" && value !== null && value !== undefined) {
              const numVal = parseFloat(value);
              updated.customDisplayPrice = isNaN(numVal) ? null : numVal;
              updated.overrideMode = "MANUAL";
            } else {
              updated.customDisplayPrice = null;
              updated.overrideMode = "AUTOMATIC";
            }
          } else if (field === "competitorPrice") {
            if (value !== "" && value !== null && value !== undefined) {
              const numVal = parseFloat(value);
              updated.competitorPrice = isNaN(numVal) ? null : numVal;
            } else {
              updated.competitorPrice = null;
            }
          } else if (field === "overrideMode") {
            if (value === "MANUAL") {
              updated.overrideMode = "MANUAL";
              if (updated.customDisplayPrice === null || updated.customDisplayPrice === undefined || updated.customDisplayPrice === "") {
                updated.customDisplayPrice = p.displayPrice || p.costPrice || 0;
              }
            } else {
              updated.overrideMode = "AUTOMATIC";
              updated.customDisplayPrice = null;
            }
          }

          const pricingPreview = computePlanPricingClient(updated, config);
          return {
            ...updated,
            ...pricingPreview,
            _dirty: true,
          };
        }
        return p;
      }),
    );
  };

  const handleCableFieldChange = (docId, field, value) => {
    setCablePackages((prev) =>
      prev.map((pkg) => {
        if (pkg.id !== docId) return pkg;
        const updated = { ...pkg, _dirty: true };
        if (field === "customDisplayPrice") {
          const parsed =
            value !== "" && value !== null && value !== undefined
              ? parseFloat(value)
              : null;
          updated.customDisplayPrice =
            parsed !== null && !isNaN(parsed) && parsed > 0 ? parsed : null;
          updated.displayPrice =
            updated.customDisplayPrice || updated.faceAmount || 0;
        } else {
          updated[field] = value;
        }
        return updated;
      }),
    );
  };

  const handleUpdateCablePackage = async (pkg) => {
    setSavingRowId(pkg.id);
    try {
      const res = await adminUpdateCablePackagePrice({
        docId: pkg.id,
        customDisplayPrice: pkg.customDisplayPrice,
        isActive: pkg.isActive !== false,
      });
      if (res?.status === "success") {
        toast.success(`Updated Cable TV package ${pkg.packageName}`);
        setCablePackages((prev) =>
          prev.map((p) => (p.id === pkg.id ? { ...p, _dirty: false } : p)),
        );
        await loadPricingData();
      } else {
        toast.error(res?.message || "Failed to update cable package.");
      }
    } catch (err) {
      toast.error(err?.details?.message || err?.message || "Cable package update failed.");
    } finally {
      setSavingRowId(null);
    }
  };

  const providerCablePackages = useMemo(() => {
    return cablePackages.filter((pkg) => {
      const matchProv = String(pkg.provider || "").toUpperCase() === activeCableProvider;
      const matchSearch =
        !searchQuery ||
        String(pkg.packageName || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(pkg.packageId || "").toLowerCase().includes(searchQuery.toLowerCase());
      return matchProv && matchSearch;
    });
  }, [cablePackages, activeCableProvider, searchQuery]);

  const networkPlans = useMemo(() => {
    return plans.filter((p) => {
      const pNet = String(p.network || "").toUpperCase();
      const matchNet = pNet === activeNetwork;
      const matchSearch =
        !searchQuery ||
        String(p.planName || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(p.planId || "").includes(searchQuery);
      return matchNet && matchSearch;
    });
  }, [plans, activeNetwork, searchQuery]);

  const kpis = useMemo(() => {
    const computeMedian = (nums) => {
      if (!nums.length) return 0;
      const sorted = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 1
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;
    };

    if (catalogView === "cable") {
      const scopedAll = cablePackages.filter(
        (pkg) => String(pkg.provider || "").toUpperCase() === activeCableProvider,
      );
      const scopedActive = scopedAll.filter((pkg) => pkg.isActive !== false);
      const profits = scopedActive.map((pkg) => Number(pkg.profit || 0));
      const totalProfit = profits.reduce((acc, val) => acc + val, 0);
      return {
        scopeLabel: activeCableProvider,
        totalPlans: scopedAll.length,
        activePlans: scopedActive.length,
        heroCount: scopedActive.length,
        medianProfit: computeMedian(profits),
        meanProfit: profits.length > 0 ? totalProfit / profits.length : 0,
        globalTotalPlans: cablePackages.length,
      };
    }

    const scopedAll = plans.filter(
      (p) => String(p.network || "").toUpperCase() === activeNetwork,
    );
    const scopedActive = scopedAll.filter((p) => p.isActive !== false);
    const heroCount = scopedActive.filter((p) =>
      Boolean(
        calculateDataPlanPricing(
          p.costPrice,
          p.network,
          p.competitorPrice,
          p.customDisplayPrice,
          p.overrideMode || "AUTOMATIC",
          config,
        ).isHero,
      ),
    ).length;

    const profits = scopedActive.map((p) =>
      Number(
        calculateDataPlanPricing(
          p.costPrice,
          p.network,
          p.competitorPrice,
          p.customDisplayPrice,
          p.overrideMode || "AUTOMATIC",
          config,
        ).profit || 0,
      ),
    );
    const totalProfit = profits.reduce((acc, val) => acc + val, 0);

    return {
      scopeLabel: activeNetwork,
      totalPlans: scopedAll.length,
      activePlans: scopedActive.length,
      heroCount,
      medianProfit: computeMedian(profits),
      meanProfit: profits.length > 0 ? totalProfit / profits.length : 0,
      globalTotalPlans: plans.length,
    };
  }, [plans, cablePackages, catalogView, activeNetwork, activeCableProvider, config]);

  return (
    <AdminLayout
      title="Data & Bill Pricing Engine"
      subtitle="Wholesale margins, competitor undercuts & live ClubKonnect catalogs"
      activeNavId="Pricing"
      onRefresh={loadPricingData}
      refreshing={loading}
    >
      <div className="space-y-6 pb-8">
        {/* Header Title Section */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pw-glass-hero p-5 sm:p-6">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-lg bg-brand-tint text-brand-400 border border-brand-400/25">
                <Sliders className="w-5 h-5" />
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
                Dynamic Data Plan Pricing Engine
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Manage competitive pricing model, ClubKonnect wholesale margins, competitor undercuts, and manual overrides.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              onClick={handleSyncClubKonnect}
              disabled={syncing || loading}
              variant="outline"
              className="border-border bg-card text-foreground hover:bg-muted transition-all shadow-xs"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${syncing ? "animate-spin text-brand-400" : ""}`} />
              {syncing ? "Syncing All Bills..." : "Sync All ClubKonnect Bills"}
            </Button>

            <Button
              onClick={handleSeedExcel}
              disabled={seeding || loading}
              variant="outline"
              className="border-amber-500/30 bg-amber-500/10 text-amber-500 dark:text-amber-300 hover:bg-amber-500/20 transition-all"
            >
              <Zap className={`w-4 h-4 mr-2 ${seeding ? "animate-spin" : ""}`} />
              {seeding ? "Seeding Excel..." : "Seed Excel Model"}
            </Button>

            <Button
              onClick={() => {
                setEditGlobalConfig(config);
                setIsConfigModalOpen(true);
              }}
              className="bg-brand-500 hover:brightness-110 text-brand-500-foreground font-semibold shadow-emerald-glow transition-all"
            >
              <Sliders className="w-4 h-4 mr-2" />
              Global Margins &amp; Rules
            </Button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between h-full min-h-[126px]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs text-muted-foreground font-medium truncate">
                {kpis.scopeLabel} Managed Plans
              </p>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand-400 border border-brand-400/25">
                <Sparkles className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="pw-num tabular-nums text-2xl font-bold text-foreground leading-tight">
                {loading ? "—" : kpis.totalPlans.toLocaleString("en-NG")}
              </h3>
              <p className="text-xs text-brand-400 font-semibold mt-1 truncate">
                {loading
                  ? "Loading live catalog..."
                  : `${kpis.activePlans} Active • ${kpis.globalTotalPlans} Total`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between h-full min-h-[126px]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs text-muted-foreground font-medium truncate">
                {catalogView === "cable" ? "Active Bouquets" : "Hero Competitive Plans"}
              </p>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20">
                <ShieldCheck className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="pw-num tabular-nums text-2xl font-bold text-amber-500 dark:text-amber-400 leading-tight">
                {loading ? "—" : kpis.heroCount.toLocaleString("en-NG")}
              </h3>
              <p className="text-xs text-muted-foreground mt-1 truncate">
                {catalogView === "cable"
                  ? `${kpis.scopeLabel} Live Packages`
                  : `Undercutting Competitors (${kpis.scopeLabel})`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between h-full min-h-[126px]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs text-muted-foreground font-medium truncate">
                Median Net Profit / Plan
              </p>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500 dark:text-emerald-400 border border-emerald-500/20">
                <TrendingUp className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="pw-num tabular-nums text-2xl font-bold text-emerald-500 dark:text-emerald-400 leading-tight">
                {loading
                  ? "—"
                  : `₦${Number(kpis.medianProfit || 0).toLocaleString("en-NG", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}`}
              </h3>
              <p className="text-xs text-emerald-500 dark:text-emerald-400 font-semibold mt-1 truncate">
                {loading
                  ? "Computing live profit..."
                  : `Avg: ₦${Number(kpis.meanProfit || 0).toLocaleString("en-NG", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })} • ${kpis.scopeLabel}`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between h-full min-h-[126px]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs text-muted-foreground font-medium truncate">
                {catalogView === "cable"
                  ? `${activeCableProvider} Commission`
                  : `${activeNetwork} Standard Margin`}
              </p>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand-400 border border-brand-400/25">
                <Percent className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="pw-num tabular-nums text-2xl font-bold text-foreground leading-tight">
                {loading
                  ? "—"
                  : catalogView === "cable"
                    ? `${kpis.activePlans} Live`
                    : `${((config.networks?.[activeNetwork]?.marginRate || 0) * 100).toFixed(0)}%`}
              </h3>
              <p className="text-xs text-muted-foreground mt-1 truncate">
                {loading
                  ? "Loading live rule..."
                  : catalogView === "cable"
                    ? "Live ClubKonnect wholesale delta"
                    : `Cashback: ${Math.round(
                        (config.networks?.[activeNetwork]?.cashbackRate ??
                          DEFAULT_DATA_PROFIT_CASHBACK_RATE) * 100,
                      )}% of profit`}
              </p>
            </div>
          </div>
        </div>

        {/* Auto-Sync Status Banner & Catalog Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-card border border-brand-400/25 rounded-xl px-4 py-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-tint text-brand-400 border border-brand-400/25 font-semibold">
              <Clock className="w-3.5 h-3.5" />
              Auto-Sync: Every {syncMeta.syncIntervalHours ?? "—"} Hours
            </span>
            <span>
              Last ClubKonnect Sync:{" "}
              <strong className="text-foreground">
                {syncMeta.lastSyncedAtIso
                  ? new Date(syncMeta.lastSyncedAtIso).toLocaleString()
                  : loading
                    ? "Loading..."
                    : "Pending First Sync"}
              </strong>
            </span>
            {syncMeta.catalogVersion && (
              <span className="text-muted-foreground font-mono">
                Snapshot v{syncMeta.catalogVersion}
              </span>
            )}
            <span className="text-muted-foreground">
              • {plans.length} Data Plans • {cablePackages.length} Cable Packages •{" "}
              {syncMeta.liveProviderMetadata?.electricityDiscos?.length ?? 0} Electricity Discos
            </span>
          </div>

          <div className="flex items-center gap-2 bg-panel p-1 rounded-lg border border-border self-start lg:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setCatalogView("data")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${catalogView === "data"
                  ? "bg-brand-500 text-brand-500-foreground shadow"
                  : "text-muted-foreground hover:text-foreground"
                }`}
            >
              <Wifi className="w-3.5 h-3.5 shrink-0" />
              Data Bundles Catalog
            </button>
            <button
              type="button"
              onClick={() => setCatalogView("cable")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${catalogView === "cable"
                  ? "bg-brand-500 text-brand-500-foreground shadow"
                  : "text-muted-foreground hover:text-foreground"
                }`}
            >
              <Tv className="w-3.5 h-3.5 shrink-0" />
              Cable TV Packages ({cablePackages.length})
            </button>
          </div>
        </div>

        {/* Network / Provider Filter Tabs & Search */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-card p-3 rounded-xl border border-border">
          {catalogView === "data" ? (
            <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
              {["MTN", "GLO", "AIRTEL", "9MOBILE"].map((net) => {
                const active = activeNetwork === net;
                return (
                  <button
                    key={net}
                    onClick={() => setActiveNetwork(net)}
                    className={`px-4 py-2 rounded-lg font-semibold text-xs sm:text-sm transition-all duration-200 ${active
                      ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                      }`}
                  >
                    {net}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
              {["DSTV", "GOTV", "STARTIMES", "SHOWMAX"].map((prov) => {
                const active = activeCableProvider === prov;
                return (
                  <button
                    key={prov}
                    onClick={() => setActiveCableProvider(prov)}
                    className={`px-4 py-2 rounded-lg font-semibold text-xs sm:text-sm transition-all duration-200 ${active
                      ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                      }`}
                  >
                    {prov}
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder={catalogView === "data" ? "Search plan name or code..." : "Search cable package or code..."}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 bg-background border-border text-foreground text-sm focus:border-brand-400"
            />
          </div>
        </div>

        {/* Interactive Pricing Grid (Data Bundles or Cable TV Packages) */}
        {catalogView === "cable" ? (
          <Card className="bg-card border-border overflow-hidden">
            <CardHeader className="p-4 border-b border-border">
              <CardTitle className="text-base sm:text-lg font-semibold text-foreground flex items-center justify-between gap-2">
                <span>{activeCableProvider} Cable TV Pricing Catalog (Live ClubKonnect Wholesale Costs)</span>
                <span className="text-xs text-muted-foreground font-normal shrink-0">
                  Showing {providerCablePackages.length} packages
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              {loading ? (
                <div className="p-12 text-center text-muted-foreground">
                  <RefreshCw className="w-8 h-8 animate-spin mx-auto text-brand-400 mb-3" />
                  Loading cable packages catalog...
                </div>
              ) : providerCablePackages.length === 0 ? (
                <div className="p-12 text-center text-muted-foreground">
                  No packages found for {activeCableProvider}. Click "Sync All ClubKonnect Bills" above.
                </div>
              ) : (
                <table className="w-full text-left text-sm text-foreground">
                  <thead className="bg-panel text-xs text-muted-foreground uppercase tracking-wider border-b border-border">
                    <tr>
                      <th className="px-4 py-3">Package Details</th>
                      <th className="px-4 py-3 text-right">ClubKonnect Cost</th>
                      <th className="px-4 py-3 text-right">Face Price (₦)</th>
                      <th className="px-4 py-3 text-right">Custom Override (₦)</th>
                      <th className="px-4 py-3 text-right">Cashback / Profit</th>
                      <th className="px-4 py-3 text-center">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {providerCablePackages.map((pkg) => (
                      <tr key={pkg.id} className="hover:bg-muted/40 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-foreground">{pkg.packageName}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">Code: {pkg.packageId}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-muted-foreground">
                          ₦{Number(pkg.costPrice || 0).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-foreground">
                          ₦{Number(pkg.faceAmount || 0).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Input
                            type="number"
                            onWheel={(e) => e.currentTarget.blur()}
                            placeholder="Default"
                            value={pkg.customDisplayPrice ?? ""}
                            onChange={(e) => handleCableFieldChange(pkg.id, "customDisplayPrice", e.target.value)}
                            className="w-28 text-right bg-background border-border text-foreground text-xs h-8 ml-auto focus:border-brand-400"
                          />
                        </td>
                        <td className="px-4 py-3 text-right font-mono">
                          <span className={Number(pkg.profit || 0) >= 0 ? "text-emerald-500 dark:text-emerald-400 font-bold" : "text-rose-500 dark:text-rose-400 font-bold"}>
                            ₦{Number(pkg.profit || 0).toLocaleString()}
                          </span>
                          <div className="text-[10px] text-muted-foreground">
                            CB: ₦{Number(pkg.cashbackAmount || 0).toLocaleString()}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            onClick={() => handleCableFieldChange(pkg.id, "isActive", pkg.isActive === false)}
                            className={`text-xs font-semibold px-2 py-1 rounded transition-all ${pkg.isActive !== false
                                ? "text-emerald-500 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20"
                                : "text-muted-foreground bg-muted opacity-70 hover:opacity-100"
                              }`}
                          >
                            {pkg.isActive !== false ? "Active" : "Disabled"}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            size="sm"
                            onClick={() => handleUpdateCablePackage(pkg)}
                            disabled={savingRowId === pkg.id}
                            className={`text-xs h-8 px-3 transition-all ${pkg._dirty
                                ? "bg-brand-500 hover:brightness-110 text-brand-500-foreground font-bold"
                                : "bg-brand-tint hover:bg-brand-500 text-brand-400 hover:text-brand-500-foreground border border-brand-400/30"
                              }`}
                          >
                            <Save className="w-3.5 h-3.5 mr-1" />
                            {savingRowId === pkg.id ? "..." : pkg._dirty ? "Save *" : "Save"}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card className="bg-card border-border overflow-hidden">
            <CardHeader className="p-4 border-b border-border">
              <CardTitle className="text-base sm:text-lg font-semibold text-foreground flex items-center justify-between gap-2">
                <span>{activeNetwork} Data Plan Pricing Catalog</span>
                <span className="text-xs text-muted-foreground font-normal shrink-0">
                  Showing {networkPlans.length} plans
                </span>
              </CardTitle>
            </CardHeader>
            {networkPlans.some((p) => p.fallbackApplied) && (
              <div className="bg-rose-500/10 border-b border-rose-500/20 px-4 py-2.5 text-xs text-rose-500 dark:text-rose-300 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
                  <span>
                    <strong>Sync Warning:</strong> {networkPlans.filter((p) => p.fallbackApplied).length} plans in {activeNetwork} have fallback defaults applied due to missing fields. Check logs or re-sync with ClubKonnect.
                  </span>
                </div>
              </div>
            )}
            <CardContent className="p-0 overflow-x-auto">
              {loading ? (
                <div className="p-12 text-center text-muted-foreground">
                  <RefreshCw className="w-8 h-8 animate-spin mx-auto text-brand-400 mb-3" />
                  Loading pricing configuration catalog...
                </div>
              ) : networkPlans.length === 0 ? (
                <div className="p-12 text-center text-muted-foreground">
                  No data plans found for {activeNetwork}. Click "Sync All ClubKonnect Bills" above.
                </div>
              ) : (
                <table className="w-full text-left text-sm text-foreground">
                  <thead className="bg-panel text-xs text-muted-foreground uppercase tracking-wider border-b border-border">
                    <tr>
                      <th className="px-4 py-3">Plan Details</th>
                      <th className="px-4 py-3 text-right">Wholesale Cost</th>
                      <th className="px-4 py-3 text-right">Competitor (₦)</th>
                      <th className="px-4 py-3 text-right">Formula Price</th>
                      <th className="px-4 py-3 text-right">Override Price (₦)</th>
                      <th className="px-4 py-3 text-center">Mode</th>
                      <th className="px-4 py-3 text-right">Net Profit</th>
                      <th className="px-4 py-3 text-center">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {networkPlans.map((plan) => {
                      const isManual = plan.overrideMode === "MANUAL";
                      const isHero = plan.isHero;
                      const profitVal = Number(plan.profit || 0);

                      return (
                        <tr key={plan.id} className="hover:bg-muted/40 transition-colors">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-foreground">{plan.planName}</div>
                            <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                              <span>Code: {plan.planId}</span>
                              <span>•</span>
                              <span>{plan.validity_period || plan.validity || "30 Days"}</span>
                              {isHero && (
                                <span className="bg-amber-500/15 text-amber-500 dark:text-amber-300 border border-amber-500/30 text-[10px] px-1.5 py-0.5 rounded font-bold">
                                  HERO
                                </span>
                              )}
                              {plan.fallbackApplied && (
                                <span
                                  className="bg-rose-500/15 text-rose-500 dark:text-rose-300 border border-rose-500/30 text-[10px] px-1.5 py-0.5 rounded font-bold cursor-help"
                                  title={`Fallback defaults applied: ${plan.fallbackReasons?.join("; ") || plan.fallbackFields?.join(", ")}`}
                                >
                                  FALLBACK: {plan.fallbackFields?.join(", ")}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3 text-right font-mono text-muted-foreground">
                            ₦{(plan.costPrice || 0).toLocaleString()}
                          </td>

                          <td className="px-4 py-3 text-right">
                            <Input
                              type="number"
                              onWheel={(e) => e.currentTarget.blur()}
                              placeholder="None"
                              value={plan.competitorPrice ?? ""}
                              onChange={(e) => handleFieldChange(plan.id, "competitorPrice", e.target.value)}
                              className="w-24 text-right bg-background border-border text-foreground text-xs h-8 ml-auto focus:border-brand-400 transition-colors"
                            />
                          </td>

                          <td className="px-4 py-3 text-right font-mono font-semibold">
                            <div className="text-foreground">
                              ₦{(plan.displayPrice || 0).toLocaleString()}
                            </div>
                            {isManual ? (
                              <span className="inline-block text-[9px] font-semibold px-1 rounded bg-amber-500/15 text-amber-500 dark:text-amber-300 border border-amber-500/30">
                                OVERRIDE
                              </span>
                            ) : isHero ? (
                              <span className="inline-block text-[9px] font-semibold px-1 rounded bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border border-emerald-500/30">
                                FORMULA
                              </span>
                            ) : null}
                          </td>

                          <td className="px-4 py-3 text-right">
                            <Input
                              type="number"
                              onWheel={(e) => e.currentTarget.blur()}
                              placeholder="Auto"
                              value={plan.customDisplayPrice ?? ""}
                              onChange={(e) => handleFieldChange(plan.id, "customDisplayPrice", e.target.value)}
                              className={`w-28 text-right bg-background text-xs h-8 ml-auto transition-all ${isManual
                                  ? "text-amber-500 dark:text-amber-300 font-bold border-amber-500/60 bg-amber-500/10 focus:border-amber-400"
                                  : "text-foreground border-border focus:border-brand-400"
                                }`}
                            />
                          </td>

                          <td className="px-4 py-3 text-center">
                            <button
                              onClick={() =>
                                handleFieldChange(
                                  plan.id,
                                  "overrideMode",
                                  isManual ? "AUTOMATIC" : "MANUAL",
                                )
                              }
                              title={isManual ? "Click to switch back to formula pricing" : "Click to activate manual override price"}
                              className={`text-[11px] font-semibold px-2 py-1 rounded-md border transition-all ${isManual
                                  ? "bg-amber-500/15 text-amber-500 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/25"
                                  : "bg-muted text-muted-foreground border-border hover:text-foreground"
                                }`}
                            >
                              {isManual ? "MANUAL" : "AUTO"}
                            </button>
                          </td>

                          <td className="px-4 py-3 text-right font-mono font-bold">
                            <span className={profitVal >= 0 ? "text-emerald-500 dark:text-emerald-400" : "text-rose-500 dark:text-rose-400"}>
                              ₦{profitVal.toLocaleString()}
                            </span>
                            <div className="text-[10px] text-muted-foreground font-normal">
                              {Math.max(0, Number(plan.displayPrice || 0) - Number(plan.costPrice || 0)) <= 0
                                ? "₦0 cashback (no profit)"
                                : `CB: ₦${(plan.cashbackAmount || 0).toLocaleString()} (${Math.round((plan.cashbackRate || 0) * 100)}% of ₦${Math.max(0, Number(plan.displayPrice || 0) - Number(plan.costPrice || 0)).toLocaleString()} profit)`}
                            </div>
                          </td>

                          <td className="px-4 py-3 text-center">
                            <button
                              onClick={() => handleFieldChange(plan.id, "isActive", !plan.isActive)}
                              className={`text-xs font-semibold px-2 py-1 rounded transition-all ${plan.isActive !== false
                                ? "text-emerald-500 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20"
                                : "text-muted-foreground bg-muted opacity-70 hover:opacity-100"
                                }`}
                            >
                              {plan.isActive !== false ? "Active" : "Disabled"}
                            </button>
                          </td>

                          <td className="px-4 py-3 text-right">
                            <Button
                              size="sm"
                              onClick={() => handleUpdatePlan(plan)}
                              disabled={savingRowId === plan.id}
                              className={`text-xs h-8 px-3 transition-all ${plan._dirty
                                  ? "bg-brand-500 hover:brightness-110 text-brand-500-foreground font-bold shadow-sm border-transparent"
                                  : "bg-brand-tint hover:bg-brand-500 text-brand-400 hover:text-brand-500-foreground border border-brand-400/30"
                                }`}
                            >
                              <Save className="w-3.5 h-3.5 mr-1" />
                              {savingRowId === plan.id ? "..." : plan._dirty ? "Save *" : "Save"}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        )}

        {/* Global Configuration Modal */}
        <Dialog open={isConfigModalOpen} onOpenChange={setIsConfigModalOpen}>
          <DialogContent className="bg-card border-border text-foreground max-w-xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold flex items-center gap-2">
                <Sliders className="w-5 h-5 text-brand-400" />
                Global Pricing Parameters
              </DialogTitle>
              <DialogDescription className="text-muted-foreground text-sm">
                Configure default network markup rates, profit-share cashback payouts (capped at{" "}
                {Math.round(MAX_DATA_PROFIT_CASHBACK_RATE * 100)}% of profit), and competitor undercut rules.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="rounded-lg border border-brand-400/25 bg-brand-tint px-3 py-2 text-[11px] text-foreground">
                <strong className="text-brand-400">Profit-Share Guardrail:</strong>{" "}
                Cashback is calculated strictly from platform profit (Selling Price &minus; ClubKonnect Cost), floored to whole Naira.
                Example: ₦200 sell &minus; ₦100 cost = ₦100 profit &rarr; <strong>₦40 cashback</strong> (40%) +{" "}
                <strong>₦60 retained profit</strong> (60%).
              </div>
              <div className="grid grid-cols-2 gap-4">
                {["MTN", "GLO", "AIRTEL", "9MOBILE"].map((net) => {
                  const netConfig = editGlobalConfig.networks?.[net] || {
                    marginRate: 0.25,
                    cashbackRate: DEFAULT_DATA_PROFIT_CASHBACK_RATE,
                  };
                  return (
                    <div key={net} className="p-3 bg-panel rounded-xl border border-border space-y-2">
                      <h4 className="font-semibold text-sm text-foreground">{net} Settings</h4>
                      <div>
                        <Label className="text-xs text-muted-foreground">Margin % (Over Cost)</Label>
                        <Input
                          type="number"
                          onWheel={(e) => e.currentTarget.blur()}
                          step="0.01"
                          value={netConfig.marginRate}
                          onChange={(e) =>
                            setEditGlobalConfig((prev) => ({
                              ...prev,
                              networks: {
                                ...prev.networks,
                                [net]: {
                                  ...netConfig,
                                  marginRate: Math.max(0, parseFloat(e.target.value) || 0),
                                },
                              },
                            }))
                          }
                          className="bg-background border-border text-foreground text-xs mt-1"
                        />
                      </div>
                      <div>
                        <Label className="text-xs text-muted-foreground">
                          Cashback Share of Profit (0.40 = 40%, max 0.70)
                        </Label>
                        <Input
                          type="number"
                          onWheel={(e) => e.currentTarget.blur()}
                          step="0.05"
                          min="0"
                          max={MAX_DATA_PROFIT_CASHBACK_RATE}
                          value={netConfig.cashbackRate}
                          onChange={(e) =>
                            setEditGlobalConfig((prev) => ({
                              ...prev,
                              networks: {
                                ...prev.networks,
                                [net]: {
                                  ...netConfig,
                                  cashbackRate: clampDataProfitCashbackRate(e.target.value, 0),
                                },
                              },
                            }))
                          }
                          className="bg-background border-border text-foreground text-xs mt-1"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3 bg-panel rounded-xl border border-border space-y-3">
                <h4 className="font-semibold text-sm text-brand-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  Competitor Undercut &amp; Hero Rules
                </h4>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-muted-foreground">Undercut Spread Min (₦)</Label>
                    <Input
                      type="number"
                      onWheel={(e) => e.currentTarget.blur()}
                      value={editGlobalConfig.undercutSpreadMin ?? 20}
                      onChange={(e) =>
                        setEditGlobalConfig((prev) => ({
                          ...prev,
                          undercutSpreadMin: parseFloat(e.target.value) || 0,
                        }))
                      }
                      className="bg-background border-border text-foreground text-xs mt-1"
                    />
                  </div>

                  <div>
                    <Label className="text-xs text-muted-foreground">Undercut Discount (₦)</Label>
                    <Input
                      type="number"
                      onWheel={(e) => e.currentTarget.blur()}
                      value={editGlobalConfig.undercutDiscount ?? 10}
                      onChange={(e) =>
                        setEditGlobalConfig((prev) => ({
                          ...prev,
                          undercutDiscount: parseFloat(e.target.value) || 0,
                        }))
                      }
                      className="bg-background border-border text-foreground text-xs mt-1"
                    />
                  </div>

                  <div>
                    <Label className="text-xs text-muted-foreground">Large Plan Threshold (₦)</Label>
                    <Input
                      type="number"
                      onWheel={(e) => e.currentTarget.blur()}
                      value={editGlobalConfig.largePlanThreshold ?? 10000}
                      onChange={(e) =>
                        setEditGlobalConfig((prev) => ({
                          ...prev,
                          largePlanThreshold: parseFloat(e.target.value) || 0,
                        }))
                      }
                      className="bg-background border-border text-foreground text-xs mt-1"
                    />
                  </div>

                  <div>
                    <Label className="text-xs text-muted-foreground">
                      Hero Profit-Share Cashback (0.40 = 40%, max 0.70)
                    </Label>
                    <Input
                      type="number"
                      onWheel={(e) => e.currentTarget.blur()}
                      step="0.05"
                      min="0"
                      max={MAX_DATA_PROFIT_CASHBACK_RATE}
                      value={editGlobalConfig.heroCashbackRate ?? DEFAULT_DATA_PROFIT_CASHBACK_RATE}
                      onChange={(e) =>
                        setEditGlobalConfig((prev) => ({
                          ...prev,
                          heroCashbackRate: clampDataProfitCashbackRate(e.target.value, 0),
                        }))
                      }
                      className="bg-background border-border text-foreground text-xs mt-1"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
              <Button
                variant="outline"
                onClick={() => setIsConfigModalOpen(false)}
                className="bg-panel text-muted-foreground border-border"
              >
                Cancel
              </Button>
              <Button
                onClick={handleSaveGlobalConfig}
                disabled={savingGlobal}
                className="bg-brand-500 hover:brightness-110 text-brand-500-foreground font-semibold"
              >
                {savingGlobal ? "Saving..." : "Save Global Rules"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </AdminLayout>
  );
}
