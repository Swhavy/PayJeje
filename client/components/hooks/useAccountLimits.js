import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/firebaseConfig";
import {
  computeWalletLimitSummary,
  getKycTierLabel,
  getLagosDateKey,
  normalizeKycTier,
} from "@shared/kycTiers";

/**
 * Live hook subscribing to today's (Africa/Lagos) `daily_totals/{YYYY-MM-DD}` doc
 * and `system_settings/kyc_tiers` config for the authenticated user.
 */
export function useAccountLimits() {
  const userDetails = useSelector((state) => state?.user?.user) || {};
  const uid = userDetails?.uid || "";
  const walletBalanceNaira = Number(userDetails?.walletBalance || 0);
  const kycTier = normalizeKycTier(userDetails?.kycTier);
  const withdrawalsLocked = Boolean(userDetails?.withdrawalsLocked);
  const accountStatus = String(userDetails?.status || "").trim();

  const [dateKey, setDateKey] = useState(() => getLagosDateKey());
  const [dailyData, setDailyData] = useState(null);
  const [settingsData, setSettingsData] = useState({});
  const [dailyLoaded, setDailyLoaded] = useState(false);

  // Refresh Lagos date key if user keeps tab open across midnight WAT
  useEffect(() => {
    const interval = setInterval(() => {
      const nextKey = getLagosDateKey();
      setDateKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!uid) {
      setDailyData(null);
      setDailyLoaded(true);
      return;
    }

    setDailyLoaded(false);
    const dailyRef = doc(db, "users", uid, "daily_totals", dateKey);
    const unsub = onSnapshot(
      dailyRef,
      (snap) => {
        setDailyData(snap.exists() ? snap.data() || {} : {});
        setDailyLoaded(true);
      },
      () => {
        setDailyData({});
        setDailyLoaded(true);
      },
    );
    return () => unsub();
  }, [uid, dateKey]);

  useEffect(() => {
    const settingsRef = doc(db, "system_settings", "kyc_tiers");
    const unsub = onSnapshot(
      settingsRef,
      (snap) => {
        setSettingsData(snap.exists() ? snap.data() || {} : {});
      },
      () => {
        setSettingsData({});
      },
    );
    return () => unsub();
  }, []);

  const usedTodayKobo = useMemo(() => {
    if (!dailyData) return 0;
    if (dailyData.outflowKobo !== undefined && dailyData.outflowKobo !== null) {
      return Number(dailyData.outflowKobo) || 0;
    }
    return Math.round((Number(dailyData.outflowNaira || 0) || 0) * 100);
  }, [dailyData]);

  const summary = useMemo(
    () =>
      computeWalletLimitSummary({
        kycTier,
        walletBalanceNaira,
        usedTodayKobo,
        settings: settingsData,
      }),
    [kycTier, walletBalanceNaira, usedTodayKobo, settingsData],
  );

  return {
    loading: Boolean(uid) && !dailyLoaded,
    dateKey,
    summary,
    kycTier,
    tierLabel: getKycTierLabel(kycTier),
    withdrawalsLocked,
    accountStatus,
    kycEnabled: settingsData?.kycEnabled !== false,
    txCount: Number(dailyData?.txCount || 0),
  };
}

export default useAccountLimits;
