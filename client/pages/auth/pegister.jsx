import { useState } from "react";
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
  GoogleAuthProvider,
  sendEmailVerification,
  setPersistence,
  signInWithCustomToken,
  signInWithPopup,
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
import { getMaxAllowedDob, validateDateOfBirth } from "@/lib/ageGate";
import { LEGAL_POLICY_VERSION } from "@/content/legalDocs";
import useCloudfunc from "@/components/useCloudfunc";
import { validateAndCanonicalizeEmail } from "@shared/emailCanonicalizer";

// For navigation
import { Link, useNavigate, useParams } from "react-router-dom";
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
  const { checkCanonicalEmailAvailability, reconcileGoogleOAuthAccount } = useCloudfunc();
  const navigate = useNavigate();
  const [genderClicked, setGenderClicked] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [field, setField] = useState(initialFormData);
  const [errors, setErrors] = useState({});
  const [verifiedEmail, setVerifiedEmail] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(null);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState("terms");
  const maxAllowedDob = getMaxAllowedDob();

  //checks if the user Email is verified
  const userEmailVerified = () => {
    onAuthStateChanged(auth, async (user) => {
      try {
        if (user) {
          await user.reload();
          if (user.emailVerified) {
            console.log("email verified...login successful");
            navigate("/dashboard");
            setAppContext({ ...appContext, spinner: false });
            // if (navigate !== "loading") {
            //   setAppContext({ ...appContext, spinner: false });
            // } else {
            //   setAppContext({ ...appContext, spinner: true });
            // }
          }
        }
      } catch (error) {
        console.log(
          "error occured internally in user email authentication block line 153",
          error,
        );
      }
    });
  };

  const handleOAuthSignup = async (provider, providerName = "Google") => {
    setOauthLoading(providerName);
    setAppContext({ ...appContext, spinner: true });
    try {
      await setPersistence(auth, browserLocalPersistence);
      const authProvider = provider || new GoogleAuthProvider();
      if (authProvider instanceof GoogleAuthProvider) {
        authProvider.setCustomParameters({ prompt: "select_account" });
      }
      const user = await signInWithPopup(auth, authProvider);
      let activeUser = user.user;

      const uid = activeUser.uid;
      const userRef = doc(db, "users", uid);
      const achievements = doc(db, "users", uid, "achievements", "stats");
      const achievementsData = {
        firstSurvey: 0,
        pointsEarned: 0,
        billPayer: 0,
        referralMaster: 0,
      };

      const docSnap = await getDoc(userRef);
      const achievementSnap = await getDoc(achievements);
      //if the user does not exist in the database create or reconcile account
      if (!docSnap.exists()) {
        const emailCheck = validateAndCanonicalizeEmail(activeUser.email || "");
        if (!emailCheck.valid) {
          await auth.signOut().catch(() => {});
          setOauthLoading(null);
          setAppContext({ ...appContext, spinner: false });
          toast.error(emailCheck.message);
          return;
        }
        let recon = null;
        try {
          recon = await reconcileGoogleOAuthAccount({ email: emailCheck.normalizedEmail });
        } catch (reconErr) {
          await auth.signOut().catch(() => {});
          setOauthLoading(null);
          setAppContext({ ...appContext, spinner: false });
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
          setAppContext({ ...appContext, spinner: false });
          navigate("/dashboard");
          return;
        }

        const userData = {
          userName: activeUser.displayName,
          userEmail: emailCheck.normalizedEmail,
          canonicalEmail: emailCheck.canonicalEmail,
          userPhoto: activeUser.photoURL,
          refferalsCount: 0,
          streak: 0,
          points: 0,
          twoFactor: false,
          authProviders: ["google.com"],
          marketingOptIn: Boolean(field.notifications),
          notificationsEnabled: Boolean(field.notifications),
          termsAccepted: true,
          termsAcceptedAt: serverTimestamp(),
          privacyAccepted: true,
          privacyAcceptedAt: serverTimestamp(),
          legalPolicyVersion: LEGAL_POLICY_VERSION,
          createdAt: serverTimestamp(),
        };
        dispatch(addUserCred(userData));
        dispatch(updateAchievement(achievementsData));
        dispatch(changeUserPhoto({ userPhoto: activeUser.photoURL }));
        await setDoc(doc(db, "users", activeUser.uid), { ...userData, referredBy: field.refLink });
        await setDoc(doc(db, "users", activeUser.uid, "achievements", "stats"), achievementsData);
        await setDoc(
          doc(db, "users", activeUser.uid, "preferences", activeUser.uid),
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
        if (!activeUser.emailVerified) {
          await sendEmailVerification(auth.currentUser).catch((e) =>
            console.warn("Verification email error:", e),
          );
          toast.success(`Verification email sent to ${emailCheck.normalizedEmail}.`);
        } else {
          toast.success("Account created successfully!");
          navigate("/dashboard");
        }

        setOauthLoading(null);
        setAppContext({ ...appContext, spinner: false });
      }
      //if the user exists in the database login the user
      else {
        const userData = docSnap.data();
        const prefRef = doc(db, "users", uid, "preferences", uid);
        const prefDoc = await getDoc(prefRef);
        const prefData = prefDoc.data();
        dispatch(addUserCred({ ...userData, ...prefData }));
        if (achievementSnap.exists()) {
          dispatch(updateAchievement(achievementSnap.data()));
        }
        userEmailVerified();
      }
      setOauthLoading(null);
      await setDoc(
        doc(db, "users", activeUser.uid),
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      );
      await setDoc(
        doc(db, "users", activeUser.uid, "lastLogin", "details01"),
        { lastLogin: Timestamp.fromDate(new Date()) },
        { merge: true },
      );
    } catch (error) {
      setOauthLoading(null);
      setAppContext({ ...appContext, spinner: false });
      console.log("error occurred while logging in with google", error);
      if (error?.code === "auth/account-exists-with-different-credential") {
        toast.info("An account already exists with this email. Redirecting you to Sign In to link Google Sign-In.");
        navigate("/auth/login");
      } else {
        toast.error(`An error occurred while logging in with ${providerName}`);
      }
    }
  };

  //signup with email and password
  const handleSubmit = async (e) => {
    //setSpin(true);
    setIsLoading(true);
    setAppContext({ ...appContext, spinner: true });
    e.preventDefault();
    // const auth = getAuth();

    try {
      if (field.password !== field.confirmPassword) {
        toast.error("Passwords do not match");
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });
        return;
      }

      const dobCheck = validateDateOfBirth(field.dateOfBirth);
      if (!dobCheck.valid) {
        toast.error(dobCheck.error);
        setErrors((prev) => ({ ...prev, dateOfBirth: dobCheck.error }));
        setCurrentStep(2);
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });
        return;
      }

      if (!field.terms) {
        toast.error("You must accept the Terms of Service and Privacy Policy.");
        setErrors((prev) => ({
          ...prev,
          terms: "You must accept the Terms of Service and Privacy Policy",
        }));
        setIsLoading(false);
        setAppContext({ ...appContext, spinner: false });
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
      const achievementsData = {
        firstSurvey: 0,
        pointsEarned: 0,
        billPayer: 0,
        referralMaster: 0,
      };

      const userData = {
        firstName: field["firstName"],
        lastName: field["lastName"],
        userEmail: emailCheck.normalizedEmail,
        canonicalEmail: emailCheck.canonicalEmail,
        userPhone: field.phone,
        userGender: field.gender,
        userName: field.userName,
        dateOfBirth: field.dateOfBirth,
        refferalsCount: 0,
        streak: 0,
        points: 0,
        marketingOptIn: Boolean(field.notifications),
        notificationsEnabled: Boolean(field.notifications),
        termsAccepted: Boolean(field.terms),
        privacyAccepted: Boolean(field.terms),
        legalPolicyVersion: LEGAL_POLICY_VERSION,
      };

      await setDoc(doc(db, "users", userID), {
        ...userData,
        referredBy: field.refLink,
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

      dispatch(addUserCred(userData));
      dispatch(updateAchievement(achievementsData));

      console.log("sucessfully signed up");
      await sendEmailVerification(auth.currentUser);
      setIsLoading(false);
      setAppContext({ ...appContext, spinner: false });
      setVerifiedEmail((prev) => (prev = true));
      //navigate("/successfulsignup");
      //setSpin(false);
    } catch (error) {
      setIsLoading(false);
      setAppContext({ ...appContext, spinner: false });
      if (error.code === "auth/email-already-in-use") {
        console.log("Email is already registered.");
        // You can show a message in UI
        toast.error("This email is already in use. Try logging in instead.");
        //navigate to login page after 3 seconds
        setTimeout(() => {
          navigate("/auth/login");
        }, 3000);
      } else if (error.message === "Passwords do not match") {
        console.log("Passwords do not match");
      } else if (error.code === "auth/invalid-email") {
        toast.error("Invalid email format.");
      } else if (error.code === "auth/weak-password") {
        toast.error("Password should be at least 6 characters.");
      } else {
        console.log("Error signing up user:", error);
        toast.error(error.message); // fallback
      }
      console.error("error signing up user", error.FirebaseError);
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
    const newErrors = {};

    if (step === 1) {
      const emailCheck = validateAndCanonicalizeEmail(field.email);
      if (!emailCheck.valid) {
        newErrors.email = emailCheck.message;
      }

      if (!field.password) newErrors.password = "Password is required";
      else if (field.password.length < 8)
        newErrors.password = "Password must be at least 8 characters";

      if (field.password !== field.confirmPassword)
        newErrors.confirmPassword = "Passwords do not match";
    }

    if (step === 2) {
      if (!field.firstName) newErrors.firstName = "First name is required";
      if (!field.lastName) newErrors.lastName = "Last name is required";
      const dobCheck = validateDateOfBirth(field.dateOfBirth);
      if (!dobCheck.valid) {
        newErrors.dateOfBirth = dobCheck.error;
      }
    }

    if (step === 3) {
      if (!field.terms) {
        newErrors.terms = "You must accept the Terms of Service and Privacy Policy";
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = async (e) => {
    if (validateStep(currentStep)) {
      if (currentStep === 1) {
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
        handleSubmit(e);
      }
    }
  };

  const handlePrev = () => {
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
                  className={`w-8 h-8 rounded-panel flex items-center justify-center font-bold text-xs transition-all ${
                    isCompleted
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
          {/* OAuth Signup (Google Only) */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                const provider = new GoogleAuthProvider();
                provider.setCustomParameters({ prompt: "select_account" });
                handleOAuthSignup(provider, "Google");
              }}
              disabled={oauthLoading !== null}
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

          <form onSubmit={handleSubmit}>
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
                  {errors.username && (
                    <p className="text-destructive text-xs mt-1">
                      {errors.username}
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
                    Minimum age: 15 years (born in 2011 or earlier)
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
                disabled={currentStep === 1}
                className="h-11 px-4"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Back</span>
              </Button>

              <Button
                type="button"
                onClick={(e) => handleNext(e)}
                className="flex-1 h-11"
              >
                <span>{currentStep === TOTAL_STEPS ? "Complete" : "Next"}</span>
                {currentStep < TOTAL_STEPS && (
                  <ChevronRight className="w-4 h-4" />
                )}
                {currentStep === TOTAL_STEPS && <Check className="w-4 h-4" />}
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
          isClose={() => setVerifiedEmail(false)}
          message={{
            status: true,
            statusMsg: "Email Verification Link Sent",
            message:
              "A verification link has been sent to your email. Please verify your email to complete the registration process.",
          }}
        />
      )}
    </div>
  );
}
