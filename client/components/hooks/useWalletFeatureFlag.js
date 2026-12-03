import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/firebaseConfig";
import { useAuth } from "@/components/AuthProvider";

export const WALLET_COMING_SOON_TITLE = "Your PayWaka wallet is coming soon";
export const WALLET_COMING_SOON_SUBTITLE =
  "Meal Vouchers, Daily Check-in Streaks, Points, and Referrals are live now. Wallets, virtual accounts, transfers, and bill payments will open once our CBN-compliant BVN verification goes live.";

/**
 * Fails closed (`false`) unless `system_settings/features.walletEnabled === true`.
 */
export function isWalletEnabledFromDoc(data) {
  return data?.walletEnabled === true;
}

export function useWalletFeatureFlag() {
  const { user: authUser, authReady } = useAuth();
  const [walletEnabled, setWalletEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady) return undefined;
    if (!authUser) {
      setWalletEnabled(false);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const unsub = onSnapshot(
      doc(db, "system_settings", "features"),
      (snap) => {
        setWalletEnabled(snap.exists() ? isWalletEnabledFromDoc(snap.data()) : false);
        setLoading(false);
      },
      () => {
        setWalletEnabled(false);
        setLoading(false);
      },
    );
    return () => unsub();
  }, [authReady, authUser?.uid]);

  return { walletEnabled, loading };
}
