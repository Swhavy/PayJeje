import { useEffect } from "react";
import { getToken, onMessage } from "firebase/messaging";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { messaging, db } from "@/firebaseConfig";
import { toast } from "sonner";

const VAPID_KEY =
  import.meta.env.VITE_FIREBASE_VAPID_KEY ||
  import.meta.env.VITE_VAPID_KEY ||
  "BAsuJAZxyu4GTfsV4aJxOOijVOrYPjlF4r4hq1K3Dk6HzAmx0JUs1sZKCQ0575kLj-Uu2uiHCttTu4njFSwHMpU";

export async function getUnifiedServiceWorkerRegistration() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) {
    return existing;
  }
  return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function syncFcmTokenForUser(uid) {
  if (
    !uid ||
    !messaging ||
    typeof window === "undefined" ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return { status: "skipped", reason: Notification?.permission || "unsupported", token: null };
  }

  const serviceWorkerRegistration = await getUnifiedServiceWorkerRegistration();
  if (!serviceWorkerRegistration) {
    return { status: "unsupported", reason: "no_service_worker", token: null };
  }

  await navigator.serviceWorker.ready.catch(() => {});

  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration,
  });

  if (!token) {
    return { status: "empty", reason: "no_token_returned", token: null };
  }

  await setDoc(
    doc(db, "users", uid, "fcmTokens", token),
    {
      token,
      platform: "web",
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 180) : "",
      updatedAt: serverTimestamp(),
      createdAt: new Date().toISOString(),
    },
    { merge: true },
  );

  return { status: "registered", token };
}

export async function requestPushPermissionAndSync(uid) {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { permission: "unsupported", token: null };
  }
  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") {
    return { permission, token: null };
  }
  const syncRes = await syncFcmTokenForUser(uid);
  return { permission, ...syncRes };
}

export const useFCM = (uid) => {
  useEffect(() => {
    if (!uid || !messaging || typeof window === "undefined" || !("Notification" in window)) {
      return;
    }

    let cancelled = false;

    const trySilentOrGestureRegistration = async () => {
      try {
        if (Notification.permission === "granted") {
          await syncFcmTokenForUser(uid);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("FCM token sync failed:", error);
        }
      }
    };

    trySilentOrGestureRegistration();

    // If permission has not been asked yet, ask only on first user gesture
    const handleFirstGesture = () => {
      if (cancelled || Notification.permission !== "default") return;
      requestPushPermissionAndSync(uid).catch((err) => {
        console.warn("FCM permission request skipped/failed:", err?.message || err);
      });
    };

    if (Notification.permission === "default") {
      window.addEventListener("pointerdown", handleFirstGesture, { once: true, capture: true });
      window.addEventListener("keydown", handleFirstGesture, { once: true, capture: true });
    }

    // Foreground message handler with deep-link support
    const unsubscribe = onMessage(messaging, (payload) => {
      const title = payload?.notification?.title || payload?.data?.title || "PayWaka";
      const body = payload?.notification?.body || payload?.data?.body || payload?.data?.message || "";
      const link = payload?.data?.link || payload?.fcmOptions?.link || "";

      if (title || body) {
        toast.info(title, {
          description: body || undefined,
          action:
            link && link.startsWith("/")
              ? {
                  label: "View",
                  onClick: () => {
                    window.location.assign(link);
                  },
                }
              : undefined,
        });
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener("pointerdown", handleFirstGesture, { capture: true });
      window.removeEventListener("keydown", handleFirstGesture, { capture: true });
      unsubscribe();
    };
  }, [uid]);
};
