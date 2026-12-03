// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";
import { getMessaging, getToken, onMessage } from "firebase/messaging";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FireBase_APIkey,
  authDomain: import.meta.env.VITE_FireBase_Auth_Domain,
  projectId: import.meta.env.VITE_FireBase_Project_ID,
  storageBucket: import.meta.env.VITE_FireBase_Storage_Bucket,
  messagingSenderId: import.meta.env.VITE_FireBase_Messaging_Sender_ID,
  appId: import.meta.env.VITE_FireBase_App_ID,
  measurementId:
    import.meta.env.VITE_FireBase_Measurement_ID ||
    import.meta.env.VITE_FireBase_Measurment_ID,
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

let analytics = null;
try {
  if (typeof window !== "undefined") {
    analytics = getAnalytics(app);
  }
} catch (e) {
  console.warn("[PayWaka] Firebase Analytics not supported in this environment:", e);
}

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);

// Initialize Firebase Messaging safely only when supported and in a secure context
let messaging = null;
try {
  if (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "Notification" in window
  ) {
    messaging = getMessaging(app);
  }
} catch (e) {
  console.warn("[PayWaka] Firebase Messaging not supported in this context:", e);
}

export { analytics, messaging };

// Re-export common modular Firestore functions to avoid dual-package module hazards
export {
  doc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  onSnapshot,
} from "firebase/firestore";
export {
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";

// ========================================================
// Safe Backend Selection & Local LAN Firebase Emulators
// ========================================================
const isDev = Boolean(import.meta.env.DEV);
const useEmulatorsFlag =
  String(import.meta.env.VITE_USE_FIREBASE_EMULATORS).trim().toLowerCase() === "true";

// Production safety barrier: production builds (where DEV is false) CANNOT enable emulators
const shouldConnectEmulators = isDev && useEmulatorsFlag;

if (shouldConnectEmulators) {
  const currentHost = typeof window !== "undefined" ? window.location.hostname : "";
  const envHost = import.meta.env.VITE_FIREBASE_EMULATOR_HOST;

  // Resolve emulator host:
  // - On desktop browser (localhost / 127.0.0.1): use "127.0.0.1"
  // - On physical phone over LAN (e.g. 192.168.1.23): use the computer's LAN IP from window.location.hostname
  // - Explicit override if VITE_FIREBASE_EMULATOR_HOST is set
  let emulatorHost = "127.0.0.1";
  if (envHost && envHost.trim()) {
    emulatorHost = envHost.trim();
  } else if (currentHost && currentHost !== "localhost" && currentHost !== "127.0.0.1") {
    emulatorHost = currentHost;
  }

  const firestorePort = 8085;
  const authPort = 9099;
  const functionsPort = 5001;
  const storagePort = 9199;

  try {
    // 1. Firestore emulator
    connectFirestoreEmulator(db, emulatorHost, firestorePort);

    // 2. Auth emulator
    connectAuthEmulator(auth, `http://${emulatorHost}:${authPort}`, {
      disableWarnings: true,
    });

    // 3. Functions emulator
    connectFunctionsEmulator(functions, emulatorHost, functionsPort);

    // 4. Storage emulator
    connectStorageEmulator(storage, emulatorHost, storagePort);

    console.info(
      `%c[PayWaka Emulator Mode]%c Connected to Firebase Emulators at ${emulatorHost} (Firestore: ${firestorePort}, Auth: ${authPort}, Functions: ${functionsPort}, Storage: ${storagePort})`,
      "background: #10b981; color: white; padding: 2px 6px; border-radius: 4px; font-weight: bold;",
      "color: inherit; font-weight: normal;"
    );
  } catch (err) {
    // Fail safely with clear diagnostic - will not silently proceed to production!
    console.error(
      "[PayWaka Emulator Error] Failed to connect to Firebase Emulators. Operations will not fall back to production.",
      err
    );
  }
} else if (isDev) {
  console.warn(
    "[PayWaka Backend Notice] Running in DEVELOPMENT connected to PRODUCTION Firebase (vtu-site-43118). Set VITE_USE_FIREBASE_EMULATORS=true in .env to use local emulators."
  );
}

// Opt-in Firebase App Check (reCAPTCHA Enterprise) — activates automatically when
// VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is configured outside emulator mode.
let appCheck = null;
const recaptchaSiteKey = String(
  import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || "",
).trim();
if (typeof window !== "undefined" && recaptchaSiteKey && !shouldConnectEmulators) {
  try {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn("[PayWaka App Check] Initialization notice:", err?.message || err);
  }
}

export { appCheck };
export default app;
