import { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import FeedbackAlert from "@/components/Alert";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSpinner } from "@/components/SpinnerProvider";
import { useAuth } from "@/components/AuthProvider";
import {
  Eye,
  EyeOff,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Check,
  Mail,
  Lock,
  User,
  Phone,
  Link as LinkIcon,
} from "lucide-react";
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendEmailVerification,
  setPersistence,
  signInWithCustomToken,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from "firebase/auth";
import { setDoc, doc, getDoc, serverTimestamp, Timestamp } from "firebase/firestore";
import {
  addUserCred,
  changeUserPhoto,
  updateAchievement,
} from "@/Features/userSlice";
import { auth, db } from "@/firebaseConfig";
import { toast, Toaster } from "sonner";
import LegalDocumentModal from "@/components/LegalDocumentModal";
import { getMaxAllowedDob } from "@/lib/ageGate";
import { LEGAL_POLICY_VERSION } from "@/content/legalDocs";
import useCloudfunc from "@/components/useCloudfunc";
import { validateAndCanonicalizeEmail } from "@shared/emailCanonicalizer";
import { reportAuthDeviceSession } from "@/lib/deviceTelemetry";
import {
  getFriendlyAuthErrorMessage,
  isPopupCancelledError,
  isPopupFallbackError,
  logAuthError,
} from "@/lib/authErrors";
import {
  validateAllSignupSteps,
  validateSignupPhone,
  validateSignupStep,
} from "@/lib/signupValidation";

// For navigation
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import Navbar from "../../components/Navbar";

const TOTAL_STEPS = 3;

const Logo = () => (
  <img
    src="/logo.png"
    alt="Paywaka Logo"
    width={120}
    height={120}
    className="rounded-full"
  />
);

export default function SignupFlow() {
  const { referredBy } = useParams();
  const dispatch = useDispatch();
  const initialFormData = {
    email: "",
    gender: "",
    phone: "",
    password: "",
    confirmPassword: "",
    firstName: "",
    userName: "",
    lastName: "",
    dateOfBirth: "",
    notifications: true,
    terms: false,
    refLink: referredBy || "",
  };
  const { appContext, setAppContext } = useSpinner();
  const { user: authUser, authReady, profileExists } = useAuth();
  const {
    checkCanonicalEmailAvailability,
    reconcileGoogleOAuthAccount,
    requestEmailVerification,
    recordAuthDeviceSession,
  } = useCloudfunc();
  const navigate = useNavigate();
  const location = useLocation();
  const [genderClicked, setGenderClicked] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [field, setField] = useState(initialFormData);
  const [errors, setErrors] = useState({});
  const [verifiedEmail, setVerifiedEmail] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(null);
  const [checkingRedirect, setCheckingRedirect] = useState(true);
  const [pendingGoogleUser, setPendingGoogleUser] = useState(null);
  const completeGoogleSignupRef = useRef(null);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState("terms");
  const maxAllowedDob = getMaxAllowedDob();

  const buildSanitizedGoogleUsername = (user) => {
    const raw = String(user?.displayName || "").trim();
    const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 30);
    if (cleaned.length >= 3) return cleaned;
    const prefix = String(user?.email || "")
      .split("@")[0]
      .replace(/[^A-Za-z0-9._-]/g, "")
      .slice(0, 30);
    return prefix.length >= 3 ? prefix : "paywaka_member";
  };

  const activatePendingGoogleOnboarding = (activeUser, normalizedEmail = "", canonicalEmail = "") => {
    const displayName = String(activeUser?.displayName || "").trim();
    const nameParts = displayName.split(/\s+/).filter(Boolean);
    const emailToUse = normalizedEmail || activeUser?.email || "";
    const suggestedUsername = buildSanitizedGoogleUsername(activeUser);

    setPendingGoogleUser({
      uid: activeUser.uid,
      email: emailToUse,
      canonicalEmail: canonicalEmail || "",
      photoURL: activeUser?.photoURL || null,
      emailVerified: Boolean(activeUser?.emailVerified),
    });
    setField((prev) => ({
      ...prev,
      email: emailToUse || prev.email,
      userName: prev.userName || suggestedUsername,
      firstName: prev.firstName || nameParts[0] || "",
      lastName: prev.lastName || nameParts.slice(1).join(" ") || "",
      phone: prev.phone || activeUser?.phoneNumber || "",
    }));
    setErrors({});
    setCurrentStep(2);
  };

  useEffect(() => {
    if (
      !authReady ||
      checkingRedirect ||
      !authUser ||
      isLoading ||
      oauthLoading !== null ||
      verifiedEmail
    ) {
      return;
    }

    if (profileExists === true) {
      if (location.state?.googleOnboarding && authUser.emailVerified) {
        navigate("/dashboard", { replace: true });
      }
      return;
    }

    const isGoogleSession = (authUser.providerData || []).some(
      (p) => p?.providerId === "google.com",
    );

    if (
      profileExists === false &&
      !pendingGoogleUser &&
      (isGoogleSession || Boolean(location.state?.googleOnboarding))
    ) {
      const emailCheck = validateAndCanonicalizeEmail(authUser.email || "");
      activatePendingGoogleOnboarding(
        authUser,
        emailCheck.valid ? emailCheck.normalizedEmail : authUser.email || "",
        emailCheck.valid ? emailCheck.canonicalEmail : "",
      );
    }
  }, [
    authReady,
    authUser,
    profileExists,
    pendingGoogleUser,
    isLoading,
    oauthLoading,
    verifiedEmail,
    checkingRedirect,
    location.state?.googleOnboarding,
    navigate,
  ]);

  const handleCancelGoogleOnboarding = async () => {
    await signOut(auth).catch(() => { });
    setPendingGoogleUser(null);
    setErrors({});
    setCurrentStep(1);
    toast.info("Google onboarding cancelled. Choose an email or another account to sign up.");
  };

  const completeGoogleSignupUser = async (initialUser) => {
    let activeUser = initialUser;

    const uid = activeUser.uid;
    const userRef = doc(db, "users", uid);
    const achievements = doc(db, "users", uid, "achievements", "stats");

    const docSnap = await getDoc(userRef);
    const achievementSnap = await getDoc(achievements);
    // If the user does not exist in Firestore, reconcile or require Steps 2 & 3
    if (!docSnap.exists()) {
      const emailCheck = validateAndCanonicalizeEmail(activeUser.email || "");
      if (!emailCheck.valid) {
        await signOut(auth).catch(() => { });
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        toast.error(emailCheck.message);
        return;
      }
      let recon = null;
      try {
        recon = await reconcileGoogleOAuthAccount({ email: emailCheck.normalizedEmail });
      } catch (reconErr) {
        logAuthError("google_signup_reconcile", reconErr);
        await signOut(auth).catch(() => { });
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        toast.error(
          reconErr?.message?.replace(/^FirebaseError:\s*/i, "") ||
          "An account with this email already exists. Please sign in instead.",
        );
        return;
      }

      if (recon?.status === "reconciled_existing" && recon?.customToken) {
        const customCred = await signInWithCustomToken(auth, recon.customToken);
        activeUser = customCred.user;
        const existingSnap = await getDoc(doc(db, "users", activeUser.uid));
        const existingAchSnap = await getDoc(doc(db, "users", activeUser.uid, "achievements", "stats"));
        const existingData = existingSnap.exists() ? existingSnap.data() : {};
        dispatch(addUserCred({ ...existingData, uid: activeUser.uid }));
        if (existingAchSnap.exists()) {
          dispatch(updateAchievement(existingAchSnap.data()));
        }
        reportAuthDeviceSession(recordAuthDeviceSession, { isInitialSignup: false });
        await Promise.allSettled([
          setDoc(
            doc(db, "users", activeUser.uid),
            { lastLogin: Timestamp.fromDate(new Date()) },
            { merge: true },
          ),
          setDoc(
            doc(db, "users", activeUser.uid, "lastLogin", "details01"),
            { lastLogin: Timestamp.fromDate(new Date()) },
            { merge: true },
          ),
        ]);
        toast.success("Signed in to your existing PayWaka account.");
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        navigate("/dashboard");
        return;
      }

      // Brand-new Google user: DO NOT skip Steps 2 & 3; hold profile creation until completion
      activatePendingGoogleOnboarding(
        activeUser,
        emailCheck.normalizedEmail,
        emailCheck.canonicalEmail,
      );
      setOauthLoading(null);
      setAppContext((prev) => ({ ...prev, spinner: false }));
      toast.info("Almost done! Complete your personal details and accept our Terms to finish setup.");
      return;
    }

    // Existing PayWaka user signing in with Google
    const userData = docSnap.data() || {};
    const prefRef = doc(db, "users", uid, "preferences", uid);
    const prefDoc = await getDoc(prefRef);
    const prefData = prefDoc.exists() ? prefDoc.data() : {};
    dispatch(addUserCred({ ...userData, ...prefData, uid }));
    if (achievementSnap.exists()) {
      dispatch(updateAchievement(achievementSnap.data()));
    }
    reportAuthDeviceSession(recordAuthDeviceSession, { isInitialSignup: false });
    await Promise.allSettled([
      setDoc(
        doc(db, "users", activeUser.uid),
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      ),
      setDoc(
        doc(db, "users", activeUser.uid, "lastLogin", "details01"),
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      ),
    ]);
    await activeUser.reload().catch(() => { });
    setOauthLoading(null);
    setAppContext((prev) => ({ ...prev, spinner: false }));
    if (activeUser.emailVerified) {
      toast.success("Signed in successfully!");
      navigate("/dashboard");
    } else {
      await requestEmailVerification({
        origin: typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com",
      }).catch(async () => {
        await sendEmailVerification(activeUser).catch(() => { });
      });
      setVerifiedEmail(true);
    }
  };

  completeGoogleSignupRef.current = completeGoogleSignupUser;

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        setOauthLoading("Google");
        setAppContext((prev) => ({ ...prev, spinner: true }));
        try {
          if (completeGoogleSignupRef.current) {
            await completeGoogleSignupRef.current(result.user);
          }
        } catch (err) {
          logAuthError("google_signup_redirect_complete", err);
          setOauthLoading(null);
          setAppContext((prev) => ({ ...prev, spinner: false }));
          if (err?.code === "auth/account-exists-with-different-credential") {
            toast.info("An account already exists with this email. Redirecting you to Sign In to link Google Sign-In.");
            navigate("/auth/login");
          } else {
            toast.error(getFriendlyAuthErrorMessage(err, { flow: "google", providerName: "Google" }));
          }
        }
      })
      .catch((error) => {
        if (!active) return;
        logAuthError("google_signup_redirect", error);
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        if (error?.code === "auth/account-exists-with-different-credential") {
          toast.info("An account already exists with this email. Redirecting you to Sign In to link Google Sign-In.");
          navigate("/auth/login");
        } else {
          toast.error(getFriendlyAuthErrorMessage(error, { flow: "google", providerName: "Google" }));
        }
      })
      .finally(() => {
        if (active) setCheckingRedirect(false);
      });
    return () => {
      active = false;
    };
  }, [navigate, setAppContext]);

  const handleOAuthSignup = async (provider, providerName = "Google") => {
    setOauthLoading(providerName);
    setAppContext((prev) => ({ ...prev, spinner: true }));
    let authProvider;
    try {
      await setPersistence(auth, browserLocalPersistence);
      authProvider = provider || new GoogleAuthProvider();
      if (authProvider instanceof GoogleAuthProvider) {
        authProvider.setCustomParameters({ prompt: "select_account" });
      }
      const user = await signInWithPopup(auth, authProvider);
      await completeGoogleSignupUser(user.user);
    } catch (error) {
      logAuthError("google_signup_popup", error);
      if (isPopupCancelledError(error)) {
        setOauthLoading(null);
        setAppContext((prev) => ({ ...prev, spinner: false }));
        return;
      }
      if (isPopupFallbackError(error)) {
        toast.info("Redirecting to Google to complete sign-in...");
        try {
          await signInWithRedirect(auth, authProvider || new GoogleAuthProvider());
          return;
        } catch (redirectError) {
          logAuthError("google_signup_redirect_fallback", redirectError);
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
        toast.info("An account already exists with this email. Redirecting you to Sign In to link Google Sign-In.");
        navigate("/auth/login");
      } else {
        toast.error(
          getFriendlyAuthErrorMessage(error, {
            flow: "google",
            providerName,
          }),
        );
      }
    }
  };

  // Final signup submission (allowed ONLY on Step 3 after all required steps pass)
  const handleSubmit = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (currentStep !== TOTAL_STEPS) return;
    if (isLoading || oauthLoading !== null) return;

    const isGoogleOnboarding = Boolean(pendingGoogleUser);
    const fullCheck = validateAllSignupSteps(field, { isGoogleOnboarding });
    if (!fullCheck.valid) {
      setErrors(fullCheck.errors);
      if (fullCheck.firstInvalidStep && fullCheck.firstInvalidStep !== currentStep) {
        setCurrentStep(fullCheck.firstInvalidStep);
      }
      const firstErr = Object.values(fullCheck.errors)[0];
      if (firstErr) toast.error(firstErr);
      return;
    }

    const phoneCheck = validateSignupPhone(field.phone);
    const trimmedFirst = field.firstName.trim();
    const trimmedLast = field.lastName.trim();
    const trimmedGender = String(field.gender || "").trim().toLowerCase();
    const trimmedDob = String(field.dateOfBirth || "").trim();
    const trimmedRef = String(field.refLink || "").trim();

    setIsLoading(true);
    setAppContext({ ...appContext, spinner: true });

    try {
      const achievementsData = {
        firstSurvey: 0,
        pointsEarned: 0,
        billPayer: 0,
        referralMaster: 0,
      };

      if (isGoogleOnboarding) {
        const activeUser = auth.currentUser;
        if (!activeUser || activeUser.uid !== pendingGoogleUser.uid) {
          setPendingGoogleUser(null);
          setCurrentStep(1);
          setIsLoading(false);
          setAppContext({ ...appContext, spinner: false });
          toast.error("Your Google sign-in session expired. Please continue with Google again.");
          return;
        }

        const emailCheck = validateAndCanonicalizeEmail(
          activeUser.email || pendingGoogleUser.email || field.email || "",
        );
        if (!emailCheck.valid) {
          toast.error(emailCheck.message);
          setIsLoading(false);
          setAppContext({ ...appContext, spinner: false });
          return;
        }

        const userID = activeUser.uid;
        const resolvedUserName =
          field.userName.trim() ||
          activeUser.displayName ||
          buildSanitizedGoogleUsername(activeUser);

        const userData = {
          firstName: trimmedFirst,
          lastName: trimmedLast,
          userEmail: emailCheck.normalizedEmail,
          canonicalEmail: emailCheck.canonicalEmail,
          userPhoto: activeUser.photoURL || null,
          userPhone: phoneCheck.normalized,
          userGender: trimmedGender,
          userName: resolvedUserName,
          dateOfBirth: trimmedDob,
          refferalsCount: 0,
          streak: 0,
          points: 0,
          twoFactor: false,
          authProviders: ["google.com"],
          marketingOptIn: Boolean(field.notifications),
          notificationsEnabled: Boolean(field.notifications),
          termsAccepted: true,
          privacyAccepted: true,
          legalPolicyVersion: LEGAL_POLICY_VERSION,
        };

        await setDoc(doc(db, "users", userID), {
          ...userData,
          referredBy: trimmedRef,
          termsAcceptedAt: serverTimestamp(),
          privacyAcceptedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          lastLogin: Timestamp.fromDate(new Date()),
        });
        await setDoc(doc(db, "users", userID, "achievements", "stats"), achievementsData);
        await setDoc(
          doc(db, "users", userID, "preferences", userID),
          {
            email: true,
            push: true,
            sms: false,
            marketing: Boolean(field.notifications),
            surveys: Boolean(field.notifications),
            rewards: true,
            twoFactor: false,
            loginAlerts: true,
            sessionTimeout: "15min",
          },
          { merge: true },
        );
        await setDoc(
          doc(db, "users", userID, "lastLogin", "details01"),
          { lastLogin: Timestamp.fromDate(new Date()) },
          { merge: true },
        );

        dispatch(addUserCred({ ...userData, uid: userID }));
        dispatch(updateAchievement(achievementsData));
        if (activeUser.photoURL) {
          dispatch(changeUserPhoto({ userPhoto: activeUser.photoURL }));
        }
        reportAuthDeviceSession(recordAuthDeviceSession, { isInitialSignup: true });

        setPendingGoogleUser(null);
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });

        await activeUser.reload().catch(() => { });
        if (activeUser.emailVerified) {
          toast.success("Account created successfully!");
          navigate("/dashboard");
        } else {
          await requestEmailVerification({
            origin: typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com",
          }).catch(async () => {
            await sendEmailVerification(activeUser).catch(() => { });
          });
          setVerifiedEmail(true);
        }
        return;
      }

      const emailCheck = validateAndCanonicalizeEmail(field.email);
      if (!emailCheck.valid) {
        toast.error(emailCheck.message);
        setErrors((prev) => ({ ...prev, email: emailCheck.message }));
        setCurrentStep(1);
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });
        return;
      }

      try {
        await checkCanonicalEmailAvailability({ email: emailCheck.normalizedEmail });
      } catch (availErr) {
        const cleanMsg =
          availErr?.message?.replace(/^FirebaseError:\s*/i, "") ||
          "This email (or an alias of it) is already registered.";
        toast.error(cleanMsg);
        setErrors((prev) => ({ ...prev, email: cleanMsg }));
        setCurrentStep(1);
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });
        return;
      }

      const userCredential = await createUserWithEmailAndPassword(
        auth,
        emailCheck.normalizedEmail,
        field.password,
      );

      const user = userCredential.user;
      const userID = user.uid;
      const achievements = doc(db, "users", userID, "achievements", "stats");

      const userData = {
        firstName: trimmedFirst,
        lastName: trimmedLast,
        userEmail: emailCheck.normalizedEmail,
        canonicalEmail: emailCheck.canonicalEmail,
        userPhone: phoneCheck.normalized,
        userGender: trimmedGender,
        userName: field.userName.trim(),
        dateOfBirth: trimmedDob,
        refferalsCount: 0,
        streak: 0,
        points: 0,
        twoFactor: false,
        authProviders: ["password"],
        marketingOptIn: Boolean(field.notifications),
        notificationsEnabled: Boolean(field.notifications),
        termsAccepted: true,
        privacyAccepted: true,
        legalPolicyVersion: LEGAL_POLICY_VERSION,
      };

      await setDoc(doc(db, "users", userID), {
        ...userData,
        referredBy: trimmedRef,
        termsAcceptedAt: serverTimestamp(),
        privacyAcceptedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
      await setDoc(achievements, achievementsData);
      await setDoc(
        doc(db, "users", userID, "preferences", userID),
        {
          email: true,
          push: true,
          sms: false,
          marketing: Boolean(field.notifications),
          surveys: Boolean(field.notifications),
          rewards: true,
          twoFactor: false,
          loginAlerts: true,
          sessionTimeout: "15min",
        },
        { merge: true },
      );

      dispatch(addUserCred({ ...userData, uid: userID }));
      dispatch(updateAchievement(achievementsData));

      console.log("sucessfully signed up");
      reportAuthDeviceSession(recordAuthDeviceSession, { isInitialSignup: true });
      await requestEmailVerification({
        origin: typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com",
      }).catch(async () => {
        await sendEmailVerification(auth.currentUser);
      });
      setIsLoading(false);
      setAppContext({ ...appContext, spinner: false });
      setVerifiedEmail(true);
    } catch (error) {
      setIsLoading(false);
      setAppContext((prev) => ({ ...prev, spinner: false }));
      logAuthError("email_signup", error);
      const friendlyMessage = getFriendlyAuthErrorMessage(error, { flow: "signup" });
      if (error?.code === "auth/email-already-in-use") {
        setErrors((prev) => ({ ...prev, email: friendlyMessage }));
        setCurrentStep(1);
      }
      toast.error(friendlyMessage);
    }
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;

    setField((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));

    if (errors[name]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[name];
        return newErrors;
      });
    }
  };

  const validateStep = (step) => {
    const res = validateSignupStep(step, field, {
      isGoogleOnboarding: Boolean(pendingGoogleUser),
    });
    setErrors(res.errors);
    return res.valid;
  };

  const handleNext = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (isLoading || oauthLoading !== null) return;

    if (!validateStep(currentStep)) {
      return;
    }

    if (currentStep === 1 && !pendingGoogleUser) {
      const emailCheck = validateAndCanonicalizeEmail(field.email);
      if (!emailCheck.valid) {
        setErrors((prev) => ({ ...prev, email: emailCheck.message }));
        return;
      }
      if (typeof navigator === "undefined" || navigator.onLine) {
        setIsLoading(true);
        try {
          await checkCanonicalEmailAvailability({ email: emailCheck.normalizedEmail });
        } catch (availErr) {
          const cleanMsg =
            availErr?.message?.replace(/^FirebaseError:\s*/i, "") ||
            "This email (or an alias of it) is already registered.";
          setErrors((prev) => ({ ...prev, email: cleanMsg }));
          toast.error(cleanMsg);
          setIsLoading(false);
          return;
        }
        setIsLoading(false);
      }
    }

    if (currentStep < TOTAL_STEPS) {
      setCurrentStep((prev) => prev + 1);
    } else {
      await handleSubmit(e);
    }
  };

  const handlePrev = () => {
    if (isLoading || oauthLoading !== null) return;
    if (pendingGoogleUser && currentStep === 2) {
      handleCancelGoogleOnboarding();
      return;
    }
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  const progressPercentage = (currentStep / TOTAL_STEPS) * 100;

  return (
    <div
      className={`min-h-screen pw-app-canvas flex items-center justify-center pt-20 pb-10 px-4 ${isLoading ? "h-screen overflow-hidden" : appContext.spinner ? "h-screen overflow-hidden" : ""}`}
    >
      <Navbar />
      <div className="w-full max-w-md space-y-5">
        {/* Progress Bar */}
        <div>
          <div className="w-full h-1.5 bg-muted rounded-pill overflow-hidden border border-border">
            <div
              className="h-full bg-brand-500 transition-all duration-500 ease-out rounded-pill"
              style={{ width: `${progressPercentage}%` }}
            />
          </div>
        </div>

        {/* Header with Step Indicators */}
        <div className="text-center space-y-3">
          <div>
            <h1 className="pw-page-title text-foreground">Create Account</h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Join thousands earning with PayWaka
            </p>
          </div>

          {/* Step Indicators */}
          <div className="flex gap-2 justify-center">
            {Array.from({ length: TOTAL_STEPS }).map((_, index) => {
              const stepNum = index + 1;
              const isActive = stepNum === currentStep;
              const isCompleted = stepNum < currentStep;

              return (
                <div
                  key={stepNum}
                  className={`w-8 h-8 rounded-panel flex items-center justify-center font-bold text-xs transition-all ${isCompleted
                    ? "bg-brand-500 text-brand-foreground shadow-sm"
                    : isActive
                      ? "bg-brand-tint text-brand-400 border border-brand-400"
                      : "pw-panel text-muted-foreground"
                    }`}
                >
                  {isCompleted ? <Check className="w-4 h-4" /> : stepNum}
                </div>
              );
            })}
          </div>
        </div>

        {/* Form Card */}
        <div className="pw-glass-hero p-5 sm:p-6 space-y-5">
          {pendingGoogleUser && (
            <div className="pw-panel border-brand-400/35 bg-brand-tint/60 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="font-bold text-brand-400 truncate">
                  Signed in with Google
                </p>
                <p className="text-muted-foreground truncate">
                  {pendingGoogleUser.email} — complete steps 2 &amp; 3 to finish
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCancelGoogleOnboarding}
                disabled={isLoading || oauthLoading !== null}
                className="h-7 px-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground shrink-0"
              >
                Use another account
              </Button>
            </div>
          )}

          {/* OAuth Signup (Google Only, Step 1 before onboarding begins) */}
          {currentStep === 1 && !pendingGoogleUser && (
            <>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const provider = new GoogleAuthProvider();
                    provider.setCustomParameters({ prompt: "select_account" });
                    handleOAuthSignup(provider, "Google");
                  }}
                  disabled={oauthLoading !== null || isLoading}
                  className="w-full inline-flex items-center justify-center gap-2.5 h-10 px-4 rounded-xl border border-border bg-card/80 hover:bg-muted/60 text-foreground text-sm font-medium transition-colors disabled:opacity-50"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                    <path
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      fill="#4285F4"
                    />
                    <path
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      fill="#34A853"
                    />
                    <path
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      fill="#FBBC05"
                    />
                    <path
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      fill="#EA4335"
                    />
                  </svg>
                  Continue with Google
                </button>
              </div>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-border"></div>
                </div>
                <div className="relative flex justify-center">
                  <span className="px-3 rounded-pill bg-card text-muted-foreground pw-label">
                    Or continue with email
                  </span>
                </div>
              </div>
            </>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleNext(e);
            }}
          >
            {/* Step 1: Account Information */}
            {currentStep === 1 && (
              <div className="space-y-3.5">
                <h2 className="pw-section-title">Account Information</h2>

                <div className="space-y-1.5">
                  <Label htmlFor="reg-email" className="pw-label block">
                    Email Address
                  </Label>
                  <Input
                    id="reg-email"
                    type="email"
                    name="email"
                    value={field.email}
                    onChange={handleInputChange}
                    placeholder="you@example.com"
                  />
                  {errors.email && (
                    <p className="text-destructive text-xs mt-1">{errors.email}</p>
                  )}
                </div>
                {/* Username */}
                <div className="space-y-1.5">
                  <Label htmlFor="reg-username" className="pw-label block">
                    Username
                  </Label>
                  <Input
                    id="reg-username"
                    type="text"
                    name="userName"
                    value={field.userName}
                    onChange={handleInputChange}
                    placeholder="RocketRider"
                  />
                  {errors.userName && (
                    <p className="text-destructive text-xs mt-1">
                      {errors.userName}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="reg-password" className="pw-label block">
                    Password
                  </Label>
                  <div className="relative">
                    <Input
                      id="reg-password"
                      type={showPassword ? "text" : "password"}
                      name="password"
                      value={field.password}
                      onChange={handleInputChange}
                      placeholder="••••••••"
                      className="pr-11"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-0 top-0 h-full px-3 text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </Button>
                  </div>
                  {errors.password && (
                    <p className="text-destructive text-xs mt-1">
                      {errors.password}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="reg-confirm-password" className="pw-label block">
                    Confirm Password
                  </Label>
                  <div className="relative">
                    <Input
                      id="reg-confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      name="confirmPassword"
                      value={field.confirmPassword}
                      onChange={handleInputChange}
                      placeholder="••••••••"
                      className="pr-11"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute right-0 top-0 h-full px-3 text-muted-foreground hover:text-foreground"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </Button>
                  </div>
                  {errors.confirmPassword && (
                    <p className="text-destructive text-xs mt-1">
                      {errors.confirmPassword}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Step 2: Personal Information */}
            {currentStep === 2 && (
              <div className="space-y-3.5">
                <h2 className="pw-section-title">Personal Information</h2>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-firstName" className="pw-label block">
                      First Name
                    </Label>
                    <Input
                      id="reg-firstName"
                      type="text"
                      name="firstName"
                      value={field.firstName}
                      onChange={handleInputChange}
                      placeholder="John"
                    />
                    {errors.firstName && (
                      <p className="text-destructive text-xs mt-1">
                        {errors.firstName}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-lastName" className="pw-label block">
                      Last Name
                    </Label>
                    <Input
                      id="reg-lastName"
                      type="text"
                      name="lastName"
                      value={field.lastName}
                      onChange={handleInputChange}
                      placeholder="Doe"
                    />
                    {errors.lastName && (
                      <p className="text-destructive text-xs mt-1">
                        {errors.lastName}
                      </p>
                    )}
                  </div>
                </div>

                {/* TelPhone */}
                <div className="space-y-1.5">
                  <Label htmlFor="reg-phone" className="pw-label block">
                    Phone Number
                  </Label>
                  <Input
                    id="reg-phone"
                    type="tel"
                    onScroll={(e) => e.target.blur()}
                    name="phone"
                    value={field.phone}
                    onChange={handleInputChange}
                    placeholder="0801 234 5678"
                    className="pw-code"
                  />
                  {errors.phone && (
                    <p className="text-destructive text-xs mt-1">{errors.phone}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="reg-dob" className="pw-label block">
                    Date of Birth
                  </Label>
                  <Input
                    id="reg-dob"
                    type="date"
                    name="dateOfBirth"
                    min="1900-01-01"
                    max={maxAllowedDob}
                    value={field.dateOfBirth}
                    onChange={handleInputChange}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Minimum age: 18 years (required for CBN KYC verification)
                  </p>
                  {errors.dateOfBirth && (
                    <p className="text-destructive text-xs mt-1">
                      {errors.dateOfBirth}
                    </p>
                  )}
                </div>

                {/* Gender */}
                <div className="space-y-1.5">
                  <Label htmlFor="reg-gender" className="pw-label block">
                    Gender
                  </Label>
                  <Select
                    value={field.gender || undefined}
                    onValueChange={(value) =>
                      handleInputChange({
                        target: { name: "gender", value, type: "select-one" },
                      })
                    }
                  >
                    <SelectTrigger
                      id="reg-gender"
                      className="pw-input text-[13px] sm:text-sm"
                    >
                      <SelectValue placeholder="Select gender" />
                    </SelectTrigger>
                    <SelectContent className="bg-popover border-border text-popover-foreground">
                      <SelectItem value="male" className="min-h-10 cursor-pointer">
                        Male
                      </SelectItem>
                      <SelectItem value="female" className="min-h-10 cursor-pointer">
                        Female
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  {errors.gender && (
                    <p className="text-destructive text-xs mt-1">{errors.gender}</p>
                  )}
                </div>

                {/* Location */}
              </div>
            )}

            {/* Step 3: Communication & Legal */}
            {currentStep === 3 && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <h2 className="pw-section-title">Terms &amp; Preferences</h2>
                  <p className="text-caption text-muted-foreground">
                    Review how we communicate with you and accept our legal terms to finish setup.
                  </p>
                </div>

                <div className="pw-panel p-4 space-y-3.5">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      name="notifications"
                      checked={field.notifications}
                      onChange={handleInputChange}
                      className="h-4 w-4 rounded border-border accent-brand-500 cursor-pointer mt-0.5 shrink-0"
                    />
                    <span className="text-xs sm:text-sm text-foreground leading-relaxed">
                      Send me product updates, cashback highlights, and promotional offers
                    </span>
                  </label>

                  <div className="pt-2 border-t border-border/60">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        name="terms"
                        checked={field.terms}
                        onChange={handleInputChange}
                        className="h-4 w-4 rounded border-border accent-brand-500 cursor-pointer mt-0.5 shrink-0"
                      />
                      <span className="text-xs sm:text-sm text-foreground leading-relaxed">
                        I have read and agree to the{" "}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setLegalModalTab("terms");
                            setLegalModalOpen(true);
                          }}
                          className="text-brand-400 font-semibold hover:underline"
                        >
                          Terms of Service
                        </button>{" "}
                        and{" "}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setLegalModalTab("privacy");
                            setLegalModalOpen(true);
                          }}
                          className="text-brand-400 font-semibold hover:underline"
                        >
                          Privacy Policy
                        </button>
                      </span>
                    </label>
                    {errors.terms && (
                      <p className="text-destructive text-xs mt-1.5">{errors.terms}</p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="flex gap-2.5 mt-6">
              <Button
                type="button"
                variant="outline"
                onClick={handlePrev}
                disabled={
                  (currentStep === 1 && !pendingGoogleUser) ||
                  isLoading ||
                  oauthLoading !== null
                }
                className="h-11 px-4"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{pendingGoogleUser && currentStep === 2 ? "Cancel" : "Back"}</span>
              </Button>

              <Button
                type="button"
                onClick={(e) => handleNext(e)}
                disabled={isLoading || oauthLoading !== null}
                className="flex-1 h-11"
              >
                <span>
                  {isLoading
                    ? currentStep === TOTAL_STEPS
                      ? "Completing..."
                      : "Checking..."
                    : currentStep === TOTAL_STEPS
                      ? "Complete"
                      : "Next"}
                </span>
                {!isLoading && currentStep < TOTAL_STEPS && (
                  <ChevronRight className="w-4 h-4" />
                )}
                {!isLoading && currentStep === TOTAL_STEPS && (
                  <Check className="w-4 h-4" />
                )}
              </Button>
            </div>
          </form>
        </div>

        {/* Sign in link */}
        {currentStep && (
          <p className="text-center text-muted-foreground text-xs sm:text-sm">
            Already have an account?{" "}
            <Link
              to="/auth/login"
              className="text-brand-600 dark:text-brand-400 hover:underline font-semibold"
            >
              Sign in
            </Link>
          </p>
        )}
      </div>
      <LegalDocumentModal
        isOpen={legalModalOpen}
        initialTab={legalModalTab}
        onClose={() => setLegalModalOpen(false)}
        onAccept={() => {
          setField((prev) => ({ ...prev, terms: true }));
          if (errors.terms) {
            setErrors((prev) => {
              const next = { ...prev };
              delete next.terms;
              return next;
            });
          }
        }}
      />
      {verifiedEmail && (
        <FeedbackAlert
          isOpen={verifiedEmail}
          isClose={() => {
            setVerifiedEmail(false);
            navigate("/dashboard");
          }}
          message={{
            status: true,
            statusMsg: "Verify Your Email & Complete BVN Check",
            message:
              "A verification link has been sent to your email. Please verify your email first, then complete a quick BVN check to activate your PayWaka virtual account (required under CBN rules).",
          }}
        />
      )}
    </div>
  );
}
