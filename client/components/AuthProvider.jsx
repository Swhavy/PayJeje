import { multiFactor, onAuthStateChanged, onIdTokenChanged } from "firebase/auth";
import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { auth, db } from "@/firebaseConfig";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { useDispatch } from "react-redux";
import {
  addUserCred,
  clearState,
  updateAchievement,
} from "@/Features/userSlice";
import {
  clearTotpSession,
  isTotpVerifiedForSession,
  markTotpVerified,
} from "@/lib/totpSession";

const AuthContext = createContext(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileExists, setProfileExists] = useState(null);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [authTime, setAuthTime] = useState(null);
  const [totpCheckTick, setTotpCheckTick] = useState(0);
  const [totpEnrollmentInProgress, setTotpEnrollmentInProgress] = useState(false);
  const [sessionTotpVerifiedUid, setSessionTotpVerifiedUid] = useState(null);
  const dispatch = useDispatch();

  const refreshTotpVerification = useCallback(() => {
    setTotpCheckTick((t) => t + 1);
  }, []);

  const markSessionTotpVerified = useCallback(
    (uid, verifiedAuthTime = null, rememberMe = true) => {
      if (!uid) return;
      const effectiveAuthTime =
        verifiedAuthTime !== null && verifiedAuthTime !== undefined
          ? Number(verifiedAuthTime)
          : authTime;
      markTotpVerified(uid, effectiveAuthTime, rememberMe);
      if (effectiveAuthTime !== null && effectiveAuthTime !== undefined) {
        setAuthTime((prev) =>
          prev === null || Number(effectiveAuthTime) >= Number(prev)
            ? Number(effectiveAuthTime)
            : prev,
        );
      }
      setSessionTotpVerifiedUid(String(uid));
      setTotpCheckTick((t) => t + 1);
    },
    [authTime],
  );

  useEffect(() => {
    const unsubscribeToken = onIdTokenChanged(auth, (firebaseUser) => {
      if (!firebaseUser) {
        setAuthTime(null);
        return;
      }
      firebaseUser
        .getIdTokenResult()
        .then((res) => {
          const parsedAuthTime = res?.claims?.auth_time ?? null;
          setAuthTime(parsedAuthTime !== null ? Number(parsedAuthTime) : null);
        })
        .catch(() => {});
    });
    return () => unsubscribeToken();
  }, []);

  useEffect(() => {
    let unSubDoc = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser(firebaseUser);
        setProfileExists(null);
        firebaseUser
          .getIdTokenResult()
          .then((res) => {
            const parsedAuthTime = res?.claims?.auth_time ?? null;
            setAuthTime(parsedAuthTime);
          })
          .catch(() => { });

        // Hydrate preferences & achievements alongside real-time user doc so
        // restored "Remember me" sessions come back with complete Redux state.
        const prefRef = doc(db, "users", firebaseUser.uid, "preferences", firebaseUser.uid);
        const achRef = doc(db, "users", firebaseUser.uid, "achievements", "stats");
        Promise.allSettled([getDoc(prefRef), getDoc(achRef)]).then(([prefRes, achRes]) => {
          let mfaEnrolled = false;
          try {
            mfaEnrolled = (multiFactor(firebaseUser)?.enrolledFactors?.length || 0) > 0;
          } catch {
            mfaEnrolled = false;
          }

          if (prefRes.status === "fulfilled" && prefRes.value.exists()) {
            const p = prefRes.value.data() || {};
            dispatch(
              addUserCred({
                ...p,
                twoFactor: mfaEnrolled || Boolean(p.twoFactor),
              }),
            );
          } else if (mfaEnrolled) {
            dispatch(addUserCred({ twoFactor: true }));
          }

          if (achRes.status === "fulfilled" && achRes.value.exists()) {
            dispatch(updateAchievement(achRes.value.data() || {}));
          }
        });

        // Attach real-time listener to user's Firestore document
        const userDocRef = doc(db, "users", firebaseUser.uid);
        if (unSubDoc) unSubDoc();

        unSubDoc = onSnapshot(
          userDocRef,
          (snapshot) => {
            if (snapshot.exists()) {
              setProfileExists(true);
              const data = snapshot.data();
              setTwoFactorEnabled(Boolean(data?.twoFactorEnabled));
              // Convert Firestore Timestamps to ISO strings so Redux state remains serializable
              const serializedData = Object.fromEntries(
                Object.entries(data).map(([key, val]) => [
                  key,
                  val && typeof val.toDate === "function" ? val.toDate().toISOString() : val,
                ])
              );
              dispatch(
                addUserCred({
                  ...serializedData,
                  uid: firebaseUser.uid,
                  userEmail: firebaseUser.email || data.email,
                  accountNumber:
                    data.accountNumber ||
                    data.account_number ||
                    data.static_account ||
                    null,
                  bankName: data.bankName || data.bank_name || null,
                  bankCode: data.bankCode || data.bank_code || null,
                  accountReference:
                    data.accountReference ||
                    data.account_reference ||
                    data.flw_ref ||
                    null,
                  barter_id: data.barter_id || data.barterId || data.barterID || null,
                  barterID: data.barter_id || data.barterId || data.barterID || null,
                  walletBalance:
                    data.walletBalance !== undefined && data.walletBalance !== null
                      ? Number(data.walletBalance)
                      : null,
                  walletBalanceKobo:
                    data.walletBalanceKobo !== undefined && data.walletBalanceKobo !== null
                      ? Number(data.walletBalanceKobo)
                      : data.walletBalance !== undefined && data.walletBalance !== null
                        ? Math.round(Number(data.walletBalance) * 100)
                        : null,
                  cashbackBalance:
                    data.cashbackBalance !== undefined && data.cashbackBalance !== null
                      ? Number(data.cashbackBalance)
                      : 0,
                  cashbackBalanceKobo:
                    data.cashbackBalanceKobo !== undefined && data.cashbackBalanceKobo !== null
                      ? Number(data.cashbackBalanceKobo)
                      : 0,
                  hasTransactionPin: !!data.hasTransactionPin,
                  lastLogin: data?.lastLogin?.toDate?.()?.toISOString() ?? null,
                  lastBalanceCheck:
                    data?.lastBalanceCheck?.toDate?.()?.toISOString() ?? null,
                })
              );
            } else {
              // User is authenticated in Auth, but onboarding profile does not exist yet
              // (e.g., transient Google user before Steps 2 & 3 are completed). Do NOT
              // auto-create a bare profile here so onboarding steps cannot be skipped.
              setProfileExists(false);
            }
          },
          (error) => {
            console.error("Real-time user snapshot listener error:", error);
          }
        );
        setAuthReady(true);
      } else {
        setUser(null);
        setProfileExists(null);
        setTwoFactorEnabled(false);
        setAuthTime(null);
        setSessionTotpVerifiedUid(null);
        setTotpEnrollmentInProgress(false);
        clearTotpSession();
        if (unSubDoc) {
          unSubDoc();
          unSubDoc = null;
        }
        // Clear stale persisted Redux user state when Firebase Auth session ends
        // (including after tab close when "Remember me" was unchecked).
        dispatch(clearState({}));
        setAuthReady(true);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unSubDoc) unSubDoc();
    };
  }, [dispatch]);

  const twoFactorVerified =
    !twoFactorEnabled ||
    totpEnrollmentInProgress ||
    Boolean(user && sessionTotpVerifiedUid === user.uid) ||
    (user ? isTotpVerifiedForSession(user.uid, authTime) : false);

  const value = {
    user,
    authReady,
    profileExists,
    isAuthenticated: !!user,
    twoFactorEnabled,
    twoFactorVerified,
    authTime,
    refreshTotpVerification,
    markSessionTotpVerified,
    setTotpEnrollmentInProgress,
    totpCheckTick,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
