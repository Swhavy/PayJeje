import React, { useState, useCallback, useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useSpinner } from "@/components/SpinnerProvider";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Eye, EyeOff, Mail, Lock } from "lucide-react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { db } from "@/firebaseConfig";
import { markTotpVerified, isTotpVerifiedForSession, clearTotpSession } from "@/lib/totpSession";
import {
  signInWithEmailAndPassword,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithCustomToken,
  linkWithCredential,
  GoogleAuthProvider,
  getMultiFactorResolver,
  TotpMultiFactorGenerator,
  sendEmailVerification,
} from "firebase/auth";
import {
  doc,
  getFirestore,
  getDoc,
  setDoc,
  collection,
  Timestamp,
} from "firebase/firestore";
import { Shield, Loader2 } from "lucide-react";
import {
  addUserCred,
  addUserInfo,
  changeUserPhoto,
  updateAchievement,
} from "@/Features/userSlice";
import { auth } from "@/firebaseConfig";
import { toast } from "sonner";
import useCloudfunc from "@/components/useCloudfunc";
import Navbar from "../../components/Navbar";
import { useNetworkStatus } from "@/components/NetworkStatusProvider";
import { validateAndCanonicalizeEmail } from "@shared/emailCanonicalizer";
import { reportAuthDeviceSession } from "@/lib/deviceTelemetry";
import {
  getFriendlyAuthErrorMessage,
  isPopupCancelledError,
  isPopupFallbackError,
  logAuthError,
} from "@/lib/authErrors";

const GoogleIcon = () => (
  <svg className="w-5 h-5" viewBox="0 0 24 24">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export default function LoginPage() {
  const [mfaResolver, setMfaResolver] = useState(null); // legacy Firebase GCIP MFA resolver
  const [serverMfaPending, setServerMfaPending] = useState(null); // server-side RFC 6238 TOTP session
  const [otpCode, setOtpCode] = useState("");
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return localStorage.getItem("paywaka_remember_me") !== "false";
    } catch {
      return true;
    }
  });
  const navigate = useNavigate();
  const location = useLocation();
  const { isOnline, reportNetworkError } = useNetworkStatus();
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [passwordResetBanner, setPasswordResetBanner] = useState(
    Boolean(location.state?.passwordResetSuccess),
  );
  //Login credentials of user
  const [field, setField] = useState(() => {
    let savedEmail = location.state?.prefillEmail || "";
    if (!savedEmail) {
      try {
        if (localStorage.getItem("paywaka_remember_me") !== "false") {
          savedEmail = localStorage.getItem("paywaka_remembered_email") || "";
        }
      } catch {
        savedEmail = "";
      }
    }
    return {
      email: savedEmail,
      password: "",
    };
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(null);
  const [checkingRedirect, setCheckingRedirect] = useState(true);
  const completeGoogleLoginRef = useRef(null);
  const handleOAuthErrorRef = useRef(null);
  const [mfaError, setMfaError] = useState(null);
  const [mfaVerifying, setMfaVerifying] = useState(false);
  const { setAppContext, appContext } = useSpinner();
  const {
    user: activeAuthUser,
    authReady,
    profileExists,
    twoFactorEnabled,
    twoFactorVerified,
    refreshTotpVerification,
    markSessionTotpVerified,
  } = useAuth();
  const dispatch = useDispatch();
  const {
    getWalletBalance,
    verifyTotpLoginCode,
    checkCanonicalEmailAvailability,
    reconcileGoogleOAuthAccount,
    requestEmailVerification,
    recordAuthDeviceSession,
  } = useCloudfunc();
  const [pendingGoogleCred, setPendingGoogleCred] = useState(null);
  const [unverifiedNotice, setUnverifiedNotice] = useState(null);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const timer = setInterval(() => {
      setVerifyCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [verifyCooldown]);

  const handleResendVerificationFromLogin = async () => {
    if (resendingVerification || verifyCooldown > 0) return;
    const currentUser = auth.currentUser;
    if (!currentUser) {
      toast.error("Please enter your email and password and click Sign In to resend the verification link.");
      return;
    }
    setResendingVerification(true);
    try {
      await currentUser.reload();
      if (currentUser.emailVerified) {
        toast.success("Your email is already verified! You can sign in now.");
        setUnverifiedNotice(null);
        return;
      }
      await requestEmailVerification({
        origin: typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com",
      }).catch(async () => {
        await sendEmailVerification(currentUser);
      });
      setVerifyCooldown(60);
      toast.success(`Verification email sent to ${currentUser.email || unverifiedNotice?.email}! Please check your inbox.`);
    } catch (err) {
      toast.error(
        err?.code === "auth/too-many-requests"
          ? "Too many verification requests. Please wait a moment and try again."
          : err?.message?.replace(/^FirebaseError:\s*/i, "") ||
          "Could not resend verification email right now.",
      );
    } finally {
      setResendingVerification(false);
    }
  };

  const handleCheckVerifiedAndContinue = async () => {
    if (checkingVerification) return;
    const currentUser = auth.currentUser;
    if (!currentUser) {
      toast.error("Please enter your email and password and click Sign In.");
      return;
    }
    setCheckingVerification(true);
    try {
      await currentUser.reload();
      await currentUser.getIdToken(true);
      if (!currentUser.emailVerified) {
        toast.info("Email is not verified yet. Please tap the verification link in your inbox.");
        return;
      }
      const { uid, userRef, docRef } = await fetchAndDispatchUserData(currentUser);
      if (docRef?.userPhoto) {
        dispatch(changeUserPhoto({ userPhoto: docRef.userPhoto || null }));
      }
      const tokenRes = await currentUser.getIdTokenResult().catch(() => null);
      const authTime = tokenRes?.claims?.auth_time ?? null;

      if (docRef?.twoFactorEnabled && !isTotpVerifiedForSession(uid, authTime)) {
        setUnverifiedNotice(null);
        setOtpCode("");
        setMfaError(null);
        setServerMfaPending({ uid, authTime, userRef, docRef });
        return;
      }

      await Promise.allSettled([
        setDoc(userRef, { lastLogin: Timestamp.fromDate(new Date()) }, { merge: true }),
        setDoc(
          doc(db, "users", uid, "lastLogin", "details01"),
          { lastLogin: Timestamp.fromDate(new Date()) },
          { merge: true },
        ),
      ]);
      setUnverifiedNotice(null);
      toast.success("Email verified! Signing you in...");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      toast.error(err?.message || "Could not refresh verification status. Please sign in again.");
    } finally {
      setCheckingVerification(false);
    }
  };

  const applyAuthPersistence = useCallback(
    async (shouldRemember, emailValue = "") => {
      try {
        await setPersistence(
          auth,
          shouldRemember ? browserLocalPersistence : browserSessionPersistence,
        );
      } catch (err) {
        console.warn("[Auth] Failed to set Firebase persistence:", err?.message || err);
      }
      try {
        localStorage.setItem("paywaka_remember_me", String(Boolean(shouldRemember)));
        if (shouldRemember && emailValue) {
          localStorage.setItem("paywaka_remembered_email", String(emailValue).trim());
        } else if (!shouldRemember) {
          localStorage.removeItem("paywaka_remembered_email");
        }
        sessionStorage.setItem("paywaka_session_active", "1");
      } catch {
        // Storage unavailable
      }
    },
    [],
  );

  // Handle redirected 2FA challenge (`?mfa=1`) or already-authenticated session
  useEffect(() => {
    if (
      !authReady ||
      checkingRedirect ||
      !activeAuthUser ||
      !activeAuthUser.emailVerified ||
      profileExists !== true ||
      isLoading ||
      oauthLoading
    ) {
      return;
    }

    if (twoFactorEnabled && !twoFactorVerified) {
      if (!serverMfaPending) {
        activeAuthUser
          .getIdTokenResult()
          .then((res) => {
            setServerMfaPending({
              uid: activeAuthUser.uid,
              authTime: res?.claims?.auth_time ?? null,
              userRef: doc(db, "users", activeAuthUser.uid),
              photoUrl: activeAuthUser.photoURL || null,
            });
          })
          .catch(() => {
            setServerMfaPending({
              uid: activeAuthUser.uid,
              authTime: null,
              userRef: doc(db, "users", activeAuthUser.uid),
              photoUrl: activeAuthUser.photoURL || null,
            });
          });
      }
      return;
    }

    const params = new URLSearchParams(location.search);
    if (!mfaResolver && !serverMfaPending && !params.get("mfa")) {
      navigate("/dashboard", { replace: true });
    }
  }, [
    authReady,
    checkingRedirect,
    activeAuthUser,
    profileExists,
    twoFactorEnabled,
    twoFactorVerified,
    isLoading,
    oauthLoading,
    mfaResolver,
    serverMfaPending,
    location.search,
    navigate,
  ]);

  const controlledInput = (e) => {
    const enter = { ...field, [e.target.id]: e.target.value };
    setField(enter);
  };

  const fetchAndDispatchUserData = async (user) => {
    const uid = user.uid;
    const userRef = doc(db, "users", uid);
    const prefRef = doc(db, "users", uid, "preferences", uid);
    const achievements = doc(db, "users", uid, "achievements", "stats");

    let userData;
    try {
      userData = await getDoc(userRef);
      if (!userData.exists()) {
        console.warn("[AUTH RECOVERY] Orphaned Auth account detected with no Firestore profile for UID:", uid);
        const recoveredData = {
          userName: user.displayName || user.email?.split("@")[0] || "User",
          userEmail: user.email || "",
          userPhoto: user.photoURL || null,
          firstName: user.displayName ? user.displayName.split(" ")[0] : "",
          lastName:
            user.displayName && user.displayName.split(" ").length > 1
              ? user.displayName.split(" ").slice(1).join(" ")
              : "",
          userPhone: user.phoneNumber || "",
          userGender: "",
          refferalsCount: 0,
          streak: 0,
          points: 0,
        };
        await setDoc(userRef, recoveredData);

        const userAchievementsSnap = await getDoc(achievements);
        if (!userAchievementsSnap.exists()) {
          await setDoc(achievements, {
            firstSurvey: 0,
            pointsEarned: 0,
            billPayer: 0,
            referralMaster: 0,
          });
        }
        userData = await getDoc(userRef);
        toast.info("Account profile initialized successfully.");
      }
    } catch (err) {
      console.error("[AUTH RECOVERY] Profile initialization failed:", err);
      throw new Error("Unable to initialize user profile. Please try again or contact support.");
    }

    const docRef = userData.data() || {};
    const userAchievements = await getDoc(achievements);
    const prefData = await getDoc(prefRef);
    const prefDocRef = prefData.exists() ? prefData.data() : {};

    // fetch wallet balance safely
    if (docRef.accountReference) {
      const wallet = await getWalletBalance(docRef.accountReference);
      if (wallet && wallet.status === "success") {
        console.log("wallet balance fetched", wallet);
        dispatch(addUserCred({ walletBalance: wallet.walletBalance }));
      } else {
        console.log("error fetching wallet balance", wallet);
        dispatch(addUserCred({ walletBalance: null }));
      }
    } else {
      dispatch(addUserCred({ walletBalance: null }));
    }

    const payload = {
      firstName: docRef.firstName || "",
      lastName: docRef.lastName || "",
      userName: docRef.userName || user.displayName || "",
      userEmail: docRef.userEmail || user.email || "",
      userState: docRef.userState || "",
      userCountry: docRef.userCountry || "",
      userGender: docRef.userGender || "",
      userPhone: docRef.userPhone || "",
      userPhoto: docRef.userPhoto || user.photoURL || null,
      accountReference: docRef.accountReference || null,
      accountNumber: docRef.accountNumber || null,
      bankName: docRef.bankName || null,
      barterID: docRef.barter_id || null,
      referralCode: docRef.referralCode || null,
      refferalsCount: docRef.refferalsCount || 0,
      streak: docRef.streak || 0,
      hasTransactionPin: !!docRef.hasTransactionPin,
      points: Number(docRef.points) || 0,
      role: docRef.role || "user",
      vendorId: docRef.vendorId || null,
      vendorBranch: docRef.vendorBranch || null,
      cashierName: docRef.cashierName || null,
    };
    dispatch(addUserCred({ ...payload, ...prefDocRef, uid }));
    dispatch(updateAchievement(userAchievements.exists() ? userAchievements.data() : {}));
    reportAuthDeviceSession(recordAuthDeviceSession, { isInitialSignup: false });
    return { uid, userRef, docRef };
  };

  //function that logs into a user account
  const handleSubmit = async (e) => {
    setIsLoading(true);
    setUnverifiedNotice(null);
    setAppContext({ ...appContext, spinner: true });
    console.log("loginnng in...");
    e.preventDefault();
    if (!isOnline) {
      setIsLoading(false);
      setAppContext({ ...appContext, spinner: false });
      return toast.error("You're offline. Please check your internet connection and try again.");
    }
    const email = field.email.trim();
    const password = field.password;
    try {
      await applyAuthPersistence(rememberMe, email);
      const userCredential = await signInWithEmailAndPassword(
        auth,
        email,
        password,
      );
      const user = userCredential.user;

      if (pendingGoogleCred) {
        try {
          await linkWithCredential(user, pendingGoogleCred);
          toast.success("Google Sign-In is now linked to your PayWaka account.");
        } catch (linkErr) {
          console.warn("[Auth] Could not link Google credential on sign-in:", linkErr?.message || linkErr);
        } finally {
          setPendingGoogleCred(null);
        }
      }

      const { uid, userRef, docRef } = await fetchAndDispatchUserData(user);
      //if the user has profile pic, dispatch it to the state if not dispatch null to the userPhoto state
      if (docRef?.userPhoto) {
        dispatch(changeUserPhoto({ userPhoto: docRef.userPhoto || null }));
      }

      const emailVerified = await checkUserEmailVerified(user, email);
      if (!emailVerified) {
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });
        return;
      }

      const tokenRes = await user.getIdTokenResult().catch(() => null);
      const authTime = tokenRes?.claims?.auth_time ?? null;

      if (docRef?.twoFactorEnabled && !isTotpVerifiedForSession(uid, authTime)) {
        setOtpCode("");
        setMfaError(null);
        setServerMfaPending({
          uid,
          authTime,
          userRef,
          docRef,
        });
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });
        return;
      }

      await setDoc(
        userRef,
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      );
      await setDoc(
        doc(db, "users", uid, "lastLogin", "details01"),
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      );
      navigate("/dashboard");
      setIsLoading(false);
      setAppContext({ ...appContext, spinner: false });
    } catch (error) {
      setIsLoading(false);
      setAppContext((prev) => ({ ...prev, spinner: false }));
      logAuthError("email_login", error);
      if (error?.code === "auth/multi-factor-auth-required") {
        // Store resolver in state — show OTP input to user
        setOtpCode("");
        setMfaError(null);
        return setMfaResolver(getMultiFactorResolver(auth, error));
      }
      if (error?.code === "auth/network-request-failed") {
        reportNetworkError();
      }
      if (error?.code === "auth/wrong-password" || error?.code === "auth/invalid-credential") {
        setFailedAttempts((c) => c + 1);
      }
      if (error?.message && error.message.includes("profile")) {
        return toast.error(error.message);
      }
      return toast.error(getFriendlyAuthErrorMessage(error, { flow: "login" }));
    }
  };
  // 2FA verification handler (supports both Server-Side RFC 6238 TOTP & legacy GCIP MFA)
  const handleMfaVerify = async () => {
    const cleanInput = String(otpCode || "").trim();
    if (!cleanInput) return;

    if (serverMfaPending) {
      setMfaVerifying(true);
      setMfaError(null);
      try {
        await applyAuthPersistence(rememberMe, field.email);
        const res = await verifyTotpLoginCode({ code: cleanInput });
        const { uid, authTime, userRef } = serverMfaPending;
        markTotpVerified(uid, res?.verifiedAuthTime ?? authTime, rememberMe);
        markSessionTotpVerified?.(uid, res?.verifiedAuthTime ?? authTime, rememberMe);
        refreshTotpVerification();

        await Promise.all([
          setDoc(
            userRef,
            { lastLogin: Timestamp.fromDate(new Date()) },
            { merge: true },
          ),
          setDoc(
            doc(db, "users", uid, "lastLogin", "details01"),
            { lastLogin: Timestamp.fromDate(new Date()) },
            { merge: true },
          ),
        ]);

        if (res?.usedRecoveryCode) {
          toast.info(
            `Signed in with recovery code. ${res.remainingRecoveryCodes} recovery code(s) remaining.`,
          );
        }
        setServerMfaPending(null);
        setOtpCode("");
        navigate("/dashboard", { replace: true });
      } catch (err) {
        const msg = String(err?.message || "").replace(/^FirebaseError:\s*/i, "");
        setMfaError(
          msg || "Incorrect code. Check your authenticator app or recovery code and try again.",
        );
      } finally {
        setMfaVerifying(false);
      }
      return;
    }

    if (!mfaResolver || cleanInput.length !== 6) return;
    setMfaVerifying(true);
    setMfaError(null);

    try {
      await applyAuthPersistence(rememberMe, field.email);
      const totpHint =
        mfaResolver.hints.find(
          (hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID,
        ) || mfaResolver.hints[0];
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(
        totpHint.uid,
        cleanInput,
      );

      const userCredential = await mfaResolver.resolveSignIn(assertion);
      const user = userCredential.user;
      const { uid, userRef, docRef } = await fetchAndDispatchUserData(user);
      if (docRef?.userPhoto) {
        dispatch(changeUserPhoto({ userPhoto: docRef.userPhoto || null }));
      }

      await Promise.all([
        setDoc(
          userRef,
          { lastLogin: Timestamp.fromDate(new Date()) },
          { merge: true },
        ),
        setDoc(
          doc(db, "users", uid, "lastLogin", "details01"),
          { lastLogin: Timestamp.fromDate(new Date()) },
          { merge: true },
        ),
      ]);
      navigate("/dashboard");
    } catch (err) {
      setMfaError(
        err.code === "auth/invalid-verification-code"
          ? "Incorrect code. Check your authenticator app and try again."
          : "Verification failed. Please try again.",
      );
    } finally {
      setMfaVerifying(false);
    }
  };

  //default authLogin Code
  // const handleOAuthLogin = async (provider) => {
  //   setOauthLoading(provider);
  //   try {
  //     console.log(`Initiating ${provider} OAuth login...`);
  //     setTimeout(() => {
  //       setOauthLoading(null);
  //       window.location.href = "/dashboard";
  //     }, 2000);
  //   } catch (error) {
  //     console.error(`${provider} OAuth error:`, error);
  //     setOauthLoading(null);
  //   }
  // };

  // Checks directly on the signed-in Firebase User whether email is verified
  const checkUserEmailVerified = useCallback(async (signedInUser, fallbackEmail = "") => {
    if (!signedInUser) return false;
    try {
      await signedInUser.reload();
      if (signedInUser.emailVerified) {
        return true;
      }
      setUnverifiedNotice({
        email: signedInUser.email || String(fallbackEmail || "").trim(),
      });
      toast.error(
        "Please verify your email before signing in. You can resend the verification link below.",
      );
      return false;
    } catch (error) {
      toast.error(
        "An internal error occurred while checking your email verification. Please try again later.",
      );
      console.log(
        "error occured internally when verifying email verification",
        error,
      );
      throw error;
    }
  }, []);

  const completeGoogleLoginUser = async (initialUser) => {
    let activeUser = initialUser;
    const uid = activeUser?.uid;
    const userRef = doc(db, "users", uid);
    const docSnap = await getDoc(userRef);

    // Case 1: Transient UID or brand-new Google user without an existing Firestore doc
    if (!docSnap.exists()) {
      const emailCheck = validateAndCanonicalizeEmail(activeUser?.email || "");
      if (!emailCheck.valid) {
        await auth.signOut().catch(() => { });
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        toast.error(emailCheck.message);
        return;
      }

      let recon = null;
      try {
        recon = await reconcileGoogleOAuthAccount({ email: emailCheck.normalizedEmail });
      } catch (reconErr) {
        logAuthError("google_login_reconcile", reconErr);
        await auth.signOut().catch(() => { });
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        toast.error(
          reconErr?.message?.replace(/^FirebaseError:\s*/i, "") ||
          "Could not complete Google sign-in. Please try again.",
        );
        return;
      }

      if (recon?.status === "reconciled_existing" && recon?.customToken) {
        const customCred = await signInWithCustomToken(auth, recon.customToken);
        activeUser = customCred.user;
        toast.success("Signed in and linked to your existing PayWaka account.");
      } else if (recon?.status !== "existing_same_uid") {
        // Brand-new Google user: require Steps 2 & 3 (Personal Info + Terms) before profile creation
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        toast.info(
          "Almost done! Please complete your personal details and accept our Terms to finish creating your account.",
        );
        navigate("/auth/register", {
          replace: true,
          state: {
            googleOnboarding: true,
            googleEmail: emailCheck.normalizedEmail,
            googleCanonicalEmail: emailCheck.canonicalEmail,
          },
        });
        return;
      }
    } else {
      // Case 2: Existing PayWaka account (including email/password users) signing in with Google
      const existingData = docSnap.data() || {};
      const backfill = {};
      if (!existingData.userPhoto && activeUser.photoURL) backfill.userPhoto = activeUser.photoURL;
      const nameParts = String(activeUser.displayName || "").trim().split(/\s+/).filter(Boolean);
      if (!existingData.firstName && nameParts[0]) backfill.firstName = nameParts[0];
      if (!existingData.lastName && nameParts.length > 1) backfill.lastName = nameParts.slice(1).join(" ");
      if (!existingData.canonicalEmail && activeUser.email) {
        const check = validateAndCanonicalizeEmail(activeUser.email, { allowPlusInCanonicalLookup: true });
        if (check.valid) backfill.canonicalEmail = check.canonicalEmail;
      }
      if (Object.keys(backfill).length > 0) {
        await setDoc(userRef, backfill, { merge: true }).catch(() => { });
      }
    }

    const {
      uid: resolvedUid,
      userRef: resolvedUserRef,
      docRef: resolvedDocRef,
    } = await fetchAndDispatchUserData(activeUser);

    if (resolvedDocRef?.userPhoto || activeUser.photoURL) {
      dispatch(changeUserPhoto({ userPhoto: resolvedDocRef?.userPhoto || activeUser.photoURL || null }));
    }

    await Promise.allSettled([
      setDoc(
        resolvedUserRef,
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      ),
      setDoc(
        doc(db, "users", resolvedUid, "lastLogin", "details01"),
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      ),
    ]);

    await activeUser.reload().catch(() => { });
    if (!activeUser.emailVerified) {
      setUnverifiedNotice({ email: activeUser.email || field.email.trim() });
      toast.error("Please verify your email before signing in. You can resend the verification link below.");
      setOauthLoading(null);
      setAppContext((prev) => ({ ...prev, spinner: false }));
      return;
    }

    const oauthTokenRes = await activeUser.getIdTokenResult().catch(() => null);
    const oauthAuthTime = oauthTokenRes?.claims?.auth_time ?? null;
    if (resolvedDocRef?.twoFactorEnabled && !isTotpVerifiedForSession(resolvedUid, oauthAuthTime)) {
      setOtpCode("");
      setMfaError(null);
      setServerMfaPending({
        uid: resolvedUid,
        authTime: oauthAuthTime,
        userRef: resolvedUserRef,
        docRef: resolvedDocRef,
      });
      setOauthLoading(null);
      setAppContext((prev) => ({ ...prev, spinner: false }));
      return;
    }

    setOauthLoading(null);
    setAppContext((prev) => ({ ...prev, spinner: false }));
    navigate("/dashboard");
  };

  const handleOAuthError = async (
    error,
    providerName = "Google",
    { authProvider = null, allowRedirectFallback = true } = {},
  ) => {
    logAuthError(
      allowRedirectFallback ? "google_login_popup" : "google_login_redirect",
      error,
    );
    if (isPopupCancelledError(error)) {
      setOauthLoading(null);
      setAppContext((prev) => ({ ...prev, spinner: false }));
      return;
    }
    if (allowRedirectFallback && isPopupFallbackError(error)) {
      toast.info("Redirecting to Google to complete sign-in...");
      try {
        await signInWithRedirect(auth, authProvider || new GoogleAuthProvider());
        return;
      } catch (redirectError) {
        logAuthError("google_login_redirect_fallback", redirectError);
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        toast.error(
          getFriendlyAuthErrorMessage(redirectError, {
            flow: "google",
            providerName,
          }),
        );
        return;
      }
    }
    setOauthLoading(null);
    setAppContext((prev) => ({ ...prev, spinner: false }));
    if (error?.code === "auth/account-exists-with-different-credential") {
      const cred = GoogleAuthProvider.credentialFromError(error);
      const existingEmail = error.customData?.email || field.email;
      if (cred) setPendingGoogleCred(cred);
      if (existingEmail) {
        setField((prev) => ({ ...prev, email: existingEmail }));
      }
      toast.info(
        "An account already exists with this email. Enter your password once to sign in and link Google Sign-In.",
      );
      return;
    }
    if (error?.code === "auth/network-request-failed") {
      reportNetworkError();
      return toast.error(
        getFriendlyAuthErrorMessage(error, { flow: "google", providerName }),
      );
    }
    if (error?.code === "auth/multi-factor-auth-required") {
      setOtpCode("");
      setMfaError(null);
      return setMfaResolver(getMultiFactorResolver(auth, error));
    }
    toast.error(
      getFriendlyAuthErrorMessage(error, { flow: "google", providerName }),
    );
  };

  completeGoogleLoginRef.current = completeGoogleLoginUser;
  handleOAuthErrorRef.current = handleOAuthError;

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        setOauthLoading("Google");
        setUnverifiedNotice(null);
        setAppContext((prev) => ({ ...prev, spinner: true }));
        try {
          if (completeGoogleLoginRef.current) {
            await completeGoogleLoginRef.current(result.user);
          }
        } catch (err) {
          if (handleOAuthErrorRef.current) {
            await handleOAuthErrorRef.current(err, "Google", {
              allowRedirectFallback: false,
            });
          }
        }
      })
      .catch(async (error) => {
        if (!active) return;
        if (handleOAuthErrorRef.current) {
          await handleOAuthErrorRef.current(error, "Google", {
            allowRedirectFallback: false,
          });
        }
      })
      .finally(() => {
        if (active) setCheckingRedirect(false);
      });
    return () => {
      active = false;
    };
  }, [setAppContext]);

  const handleOAuthLogin = async (provider, providerName = "Google") => {
    setOauthLoading(providerName);
    setUnverifiedNotice(null);
    if (!isOnline) {
      setOauthLoading(null);
      return toast.error("You're offline. Please check your internet connection and try again.");
    }
    setAppContext((prev) => ({ ...prev, spinner: true }));
    let authProvider;
    try {
      await applyAuthPersistence(rememberMe, field.email);
      authProvider = provider || new GoogleAuthProvider();
      if (authProvider instanceof GoogleAuthProvider) {
        authProvider.setCustomParameters({ prompt: "select_account" });
      }
      const user = await signInWithPopup(auth, authProvider);
      await completeGoogleLoginUser(user.user);
    } catch (error) {
      await handleOAuthError(error, providerName, {
        authProvider,
        allowRedirectFallback: true,
      });
    }
  };

  if (mfaResolver || serverMfaPending) {
    const cleanOtpLen = otpCode.replace(/[^A-Za-z0-9]/g, "").length;
    const isCodeReady = serverMfaPending ? cleanOtpLen >= 6 : otpCode.replace(/\D/g, "").length === 6;

    return (
      <div className="fixed inset-0 bg-black/65 backdrop-blur-md flex items-center justify-center p-4 z-50">
        <div className="pw-glass-hero p-6 sm:p-8 max-w-sm w-full shadow-2xl space-y-5">
          {/* Icon */}
          <div className="flex justify-center">
            <div className="pw-tile h-14 w-14 rounded-pill">
              <Shield className="w-7 h-7" />
            </div>
          </div>

          {/* Heading */}
          <div className="text-center space-y-1.5">
            <h2 className="text-section-title text-foreground">
              Two-Factor Authentication
            </h2>
            <p className="text-caption text-muted-foreground">
              {serverMfaPending
                ? "Enter your 6-digit authenticator code (or a backup recovery code) to continue"
                : "Enter the 6-digit code from your authenticator app to continue"}
            </p>
          </div>

          {/* OTP Input */}
          <input
            type="text"
            inputMode={serverMfaPending ? "text" : "numeric"}
            maxLength={9}
            placeholder="000000"
            aria-label="Two-factor authentication code"
            value={otpCode}
            onChange={(e) => {
              const v = serverMfaPending
                ? e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 9)
                : e.target.value.replace(/\D/g, "").slice(0, 6);
              setOtpCode(v);
              setMfaError(null);
            }}
            className="pw-input pw-code h-14 text-center text-xl sm:text-2xl tracking-[0.3em]"
            autoFocus
          />

          {/* Error */}
          {mfaError && (
            <div className="bg-destructive/10 border border-destructive/25 rounded-panel px-4 py-3">
              <p className="text-destructive text-caption font-semibold text-center">{mfaError}</p>
            </div>
          )}

          {/* Verify Button */}
          <Button
            type="button"
            onClick={handleMfaVerify}
            disabled={!isCodeReady || mfaVerifying}
            className="w-full h-12"
          >
            {mfaVerifying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              "Verify & Sign In"
            )}
          </Button>

          {/* Back link */}
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setMfaResolver(null);
              if (serverMfaPending) {
                setServerMfaPending(null);
                clearTotpSession();
                auth.signOut().catch(() => { });
              }
            }}
            className="w-full text-muted-foreground"
          >
            ← Back to sign in
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen pw-app-canvas flex items-center justify-center pt-20 pb-8 px-4 ${isLoading || appContext.spinner ? "h-screen overflow-hidden" : ""}`}
    >
      <Navbar />
      <div className="w-full max-w-md">
        <div className="pw-glass-hero p-5 sm:p-6 space-y-5">
          <div className="text-center space-y-1">
            <h1 className="pw-page-title text-foreground">Welcome Back</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Sign in to your account to continue
            </p>
          </div>

          {passwordResetBanner && (
            <div className="pw-panel border-brand-400/30 bg-brand-tint/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-brand-400">
                Password updated successfully. Sign in with your new password.
              </span>
              <button
                type="button"
                onClick={() => setPasswordResetBanner(false)}
                className="text-muted-foreground hover:text-foreground font-bold shrink-0"
                aria-label="Dismiss notice"
              >
                ×
              </button>
            </div>
          )}

          {unverifiedNotice && (
            <div className="pw-panel border-amber-500/35 bg-amber-500/10 px-4 py-3 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-bold text-amber-300">Email Verification Required</p>
                  <p className="text-muted-foreground leading-relaxed">
                    Please verify{" "}
                    <span className="font-semibold text-foreground">{unverifiedNotice.email}</span>{" "}
                    before accessing your wallet.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUnverifiedNotice(null);
                    auth.signOut().catch(() => { });
                  }}
                  className="text-muted-foreground hover:text-foreground font-bold shrink-0"
                  aria-label="Dismiss verification notice"
                >
                  ×
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={resendingVerification || checkingVerification || verifyCooldown > 0}
                  onClick={handleResendVerificationFromLogin}
                  className="flex-1 h-9 text-xs font-bold border-amber-500/40 text-amber-200 hover:bg-amber-500/15"
                >
                  {resendingVerification
                    ? "Sending..."
                    : verifyCooldown > 0
                      ? `Resend (${verifyCooldown}s)`
                      : "Resend Verification Email"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={checkingVerification || resendingVerification}
                  onClick={handleCheckVerifiedAndContinue}
                  className="flex-1 h-9 text-xs font-bold"
                >
                  {checkingVerification ? "Checking..." : "I've Verified — Continue"}
                </Button>
              </div>
            </div>
          )}

          {pendingGoogleCred && (
            <div className="pw-panel border-brand-400/35 bg-brand-tint/60 px-4 py-3 flex items-start justify-between gap-2 text-xs">
              <div className="space-y-0.5">
                <p className="font-bold text-brand-400">Link Your Google Account</p>
                <p className="text-muted-foreground leading-relaxed">
                  An account for{" "}
                  <span className="font-semibold text-foreground">{field.email}</span>{" "}
                  already exists. Sign in with your password once to enable 1-click Google Sign-In.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingGoogleCred(null)}
                className="text-muted-foreground hover:text-foreground font-bold shrink-0"
                aria-label="Cancel Google link"
              >
                ×
              </button>
            </div>
          )}

          <div className="space-y-5">
            <div className="space-y-2.5">
              <Button
                type="button"
                variant="outline"
                className="w-full h-11 text-sm font-semibold"
                onClick={() => {
                  const provider = new GoogleAuthProvider();
                  provider.setCustomParameters({ prompt: "select_account" });
                  handleOAuthLogin(provider, "Google");
                }}
                disabled={oauthLoading !== null}
              >
                {oauthLoading === "Google" ? (
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                ) : (
                  <GoogleIcon />
                )}
                <span className="ml-2">Continue with Google</span>
              </Button>
            </div>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <Separator className="w-full" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="px-3 rounded-pill bg-card text-muted-foreground pw-label">
                  Or continue with email
                </span>
              </div>
            </div>

            <form onSubmit={(e) => handleSubmit(e)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="pw-label block">
                  Email
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 pointer-events-none" />
                  <Input
                    id="email"
                    value={field.email}
                    onChange={(e) => controlledInput(e)}
                    type="email"
                    placeholder="Enter your email"
                    className="pl-10"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password" className="pw-label block">
                  Password
                </Label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 pointer-events-none" />
                  <Input
                    id="password"
                    value={field.password}
                    onChange={(e) => controlledInput(e)}
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter your password"
                    className="pl-10 pr-12"
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-0 top-0 h-full px-3 text-muted-foreground hover:text-foreground"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2">
                  <input
                    id="remember"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setRememberMe(next);
                      try {
                        localStorage.setItem("paywaka_remember_me", String(next));
                        if (!next) {
                          localStorage.removeItem("paywaka_remembered_email");
                        }
                      } catch {
                        // Storage unavailable
                      }
                    }}
                    className="h-4 w-4 rounded border-border accent-brand-500 cursor-pointer"
                  />
                  <Label
                    htmlFor="remember"
                    className="text-caption text-muted-foreground cursor-pointer"
                  >
                    Remember me
                  </Label>
                </div>
                <Link
                  to={
                    field.email?.trim()
                      ? `/auth/forgot-password?email=${encodeURIComponent(field.email.trim())}`
                      : "/auth/forgot-password"
                  }
                  state={{ email: field.email?.trim() || "" }}
                  className="text-caption font-semibold text-brand-400 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>

              {failedAttempts >= 2 && (
                <div className="pw-panel border-warning/30 bg-warning/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-foreground/90 font-medium">
                    Trouble signing in?
                  </span>
                  <Link
                    to={
                      field.email?.trim()
                        ? `/auth/forgot-password?email=${encodeURIComponent(field.email.trim())}`
                        : "/auth/forgot-password"
                    }
                    state={{ email: field.email?.trim() || "" }}
                    className="font-bold text-brand-400 hover:underline shrink-0"
                  >
                    Reset password &rarr;
                  </Link>
                </div>
              )}

              <Button
                type="submit"
                className="w-full h-11"
                disabled={isLoading || oauthLoading !== null}
              >
                {isLoading ? "Signing in..." : "Sign In"}
              </Button>
            </form>

            <div className="text-center">
              <p className="text-xs sm:text-sm text-muted-foreground">
                Don&apos;t have an account?{" "}
                <Link
                  to="/auth/register"
                  className="font-semibold text-brand-400 hover:underline"
                >
                  Sign up
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
