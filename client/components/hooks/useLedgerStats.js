import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { useSelector } from "react-redux";
import { auth, db } from "@/firebaseConfig";
import { computeLedgerStats } from "@/lib/ledgerStats";

/**
 * Real-time single-source-of-truth ledger statistics hook backed by
 * `users/{uid}/Transactions`. Feeds Wallet, Dashboard, Meals, and Gift Cards.
 */
export function useLedgerStats(explicitUid = null) {
  const reduxUid = useSelector((state) => state.user?.user?.uid);
  const [authUid, setAuthUid] = useState(() => auth.currentUser?.uid || null);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setAuthUid(firebaseUser?.uid || null);
    });
    return () => unsub();
  }, []);

  const uid =
    explicitUid ||
    authUid ||
    reduxUid ||
    (import.meta.env.DEV ? "dev_user_123" : null);

  useEffect(() => {
    if (!uid) {
      setTransactions([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const txRef = collection(db, "users", uid, "Transactions");
    let unsub = () => {};

    const attachListener = (useOrdered) => {
      const q = useOrdered ? query(txRef, orderBy("createdAt", "desc")) : query(txRef);
      return onSnapshot(
        q,
        (snapshot) => {
          const docs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
          setTransactions(docs);
          setLoading(false);
        },
        (err) => {
          if (useOrdered) {
            console.warn("[useLedgerStats] Ordered query fallback:", err?.message);
            unsub = attachListener(false);
            return;
          }
          console.warn("[useLedgerStats] Listener error:", err?.message || err);
          setError(err);
          setTransactions([]);
          setLoading(false);
        },
      );
    };

    unsub = attachListener(true);

    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, [uid]);

  const stats = useMemo(() => computeLedgerStats(transactions), [transactions]);

  return {
    ...stats,
    transactions,
    loading,
    error,
    uid,
  };
}

export default useLedgerStats;
