import { useCallback, useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { useSelector } from "react-redux";
import { auth, db } from "@/firebaseConfig";

function formatNotificationTime(raw) {
  if (!raw) return "Just now";
  let date = null;
  if (typeof raw?.toDate === "function") date = raw.toDate();
  else if (typeof raw?.seconds === "number") date = new Date(raw.seconds * 1000);
  else date = new Date(raw);

  if (!date || Number.isNaN(date.getTime())) return String(raw);

  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString("en-NG", { dateStyle: "medium" });
}

/**
 * Live notifications hook backed by `users/{uid}/notifications`.
 * Returns an empty list (never hardcoded sample data) when no notifications exist.
 */
export function useNotifications(maxItems = 25) {
  const reduxUid = useSelector((state) => state.user?.user?.uid);
  const [authUid, setAuthUid] = useState(() => auth.currentUser?.uid || null);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setAuthUid(u?.uid || null));
    return () => unsub();
  }, []);

  const uid = authUid || reduxUid || null;

  useEffect(() => {
    if (!uid) {
      setNotifications([]);
      setLoading(false);
      return;
    }

    const notifRef = collection(db, "users", uid, "notifications");
    const q = query(notifRef, orderBy("createdAt", "desc"), limit(maxItems));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => {
            const data = d.data() || {};
            return {
              id: d.id,
              type: data.type || "info",
              category: data.category || "system",
              source: data.source || "system",
              link: data.link || null,
              title: data.title || "Notification",
              message: data.message || "",
              details: data.details || "",
              read: Boolean(data.read),
              dismissed: Boolean(data.dismissed),
              timestamp:
                data.timestamp && typeof data.timestamp === "string"
                  ? data.timestamp
                  : formatNotificationTime(data.createdAt || data.timestamp),
            };
          })
          .filter((item) => !item.dismissed);
        setNotifications(items);
        setLoading(false);
      },
      (err) => {
        console.warn("[useNotifications] Unable to load notifications:", err?.message);
        setNotifications([]);
        setLoading(false);
      },
    );

    return () => unsub();
  }, [uid, maxItems]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const markAsRead = useCallback(
    async (id) => {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
      );
      if (!uid || !id) return;
      try {
        await updateDoc(doc(db, "users", uid, "notifications", String(id)), {
          read: true,
        });
      } catch {
        // Optimistic update already applied
      }
    },
    [uid],
  );

  const markAllAsRead = useCallback(async () => {
    const unread = notifications.filter((n) => !n.read);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (!uid || unread.length === 0) return;
    await Promise.allSettled(
      unread.map((n) =>
        updateDoc(doc(db, "users", uid, "notifications", String(n.id)), {
          read: true,
        }),
      ),
    );
  }, [uid, notifications]);

  const dismissNotification = useCallback(
    async (id) => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      if (!uid || !id) return;
      try {
        await deleteDoc(doc(db, "users", uid, "notifications", String(id)));
      } catch {
        try {
          await updateDoc(doc(db, "users", uid, "notifications", String(id)), {
            dismissed: true,
          });
        } catch {
          // Already hidden locally
        }
      }
    },
    [uid],
  );

  return {
    notifications,
    unreadCount,
    loading,
    markAsRead,
    markAllAsRead,
    dismissNotification,
  };
}

export default useNotifications;
