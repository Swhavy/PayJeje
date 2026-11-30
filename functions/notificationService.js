const DEAD_FCM_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

function chunkArray(items, chunkSize) {
  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Write a structured in-app notification to `users/{uid}/notifications` and
 * optionally push it to all registered FCM tokens for that user.
 * Non-throwing so downstream financial flows are never disrupted.
 */
export async function dispatchUserNotification({
  db,
  admin,
  getMessaging,
  logger = console,
  uid,
  title,
  message,
  type = "info",
  category = "system",
  details = "",
  link = null,
  source = "system",
  metadata = {},
  sendPush = true,
}) {
  if (!uid || !db || !admin) {
    return { notificationId: null, pushSuccessCount: 0, pushFailureCount: 0 };
  }

  let notificationId = null;
  let pushSuccessCount = 0;
  let pushFailureCount = 0;

  try {
    const notifRef = db.collection("users").doc(uid).collection("notifications").doc();
    notificationId = notifRef.id;
    await notifRef.set({
      title: String(title || "PayWaka Notification"),
      message: String(message || ""),
      details: String(details || ""),
      type: String(type || "info"),
      category: String(category || "system"),
      link: link ? String(link) : null,
      source: String(source || "system"),
      read: false,
      dismissed: false,
      metadata: metadata && typeof metadata === "object" ? metadata : {},
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (err) {
    logger?.warn?.(`[NotificationService] Failed to write in-app notification for ${uid}:`, err?.message || err);
  }

  if (sendPush && getMessaging) {
    try {
      const tokensSnap = await db.collection("users").doc(uid).collection("fcmTokens").get();
      if (!tokensSnap.empty) {
        const tokenDocs = tokensSnap.docs
          .map((d) => ({ ref: d.ref, token: d.data()?.token }))
          .filter((entry) => typeof entry.token === "string" && entry.token.length > 0);

        const batches = chunkArray(tokenDocs, 500);
        for (const batch of batches) {
          const resp = await getMessaging().sendEachForMulticast({
            tokens: batch.map((b) => b.token),
            notification: {
              title: String(title || "PayWaka"),
              body: String(message || ""),
            },
            data: {
              link: String(link || "/Notifications"),
              category: String(category || "system"),
              type: String(type || "info"),
              notificationId: String(notificationId || ""),
            },
            webpush: {
              headers: { Urgency: "high" },
              notification: {
                title: String(title || "PayWaka"),
                body: String(message || ""),
                icon: "/logo.png",
                badge: "/plogo.svg",
                tag: `paywaka-${String(category || type || "general")}`,
              },
              fcmOptions: {
                link: String(link || "/Notifications"),
              },
            },
          });

          pushSuccessCount += Number(resp?.successCount || 0);
          pushFailureCount += Number(resp?.failureCount || 0);

          const cleanupOps = [];
          resp?.responses?.forEach((r, idx) => {
            if (!r.success && DEAD_FCM_CODES.has(r.error?.code)) {
              cleanupOps.push(batch[idx].ref.delete().catch(() => {}));
            }
          });
          if (cleanupOps.length > 0) {
            await Promise.allSettled(cleanupOps);
          }
        }
      }
    } catch (fcmErr) {
      logger?.warn?.(`[NotificationService] Push skipped/failed for ${uid}:`, fcmErr?.message || fcmErr);
    }
  }

  return { notificationId, pushSuccessCount, pushFailureCount };
}

/**
 * Broadcast or batch-send notifications to multiple user UIDs with Firestore batches
 * (400 docs/batch) and chunked FCM multicast (500 tokens/call).
 */
export async function dispatchBulkNotifications({
  db,
  admin,
  getMessaging,
  logger = console,
  targetUids = [],
  payload = {},
  sendPush = true,
}) {
  const uniqueUids = Array.from(
    new Set(
      (Array.isArray(targetUids) ? targetUids : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean),
    ),
  );

  if (uniqueUids.length === 0) {
    return { recipientCount: 0, pushSuccessCount: 0, pushFailureCount: 0 };
  }

  const title = String(payload.title || "PayWaka Update");
  const message = String(payload.message || "");
  const details = String(payload.details || "");
  const type = String(payload.type || "info");
  const category = String(payload.category || "announcement");
  const link = payload.link ? String(payload.link) : "/Notifications";
  const source = String(payload.source || "admin");
  const metadata = payload.metadata && typeof payload.metadata === "object" ? payload.metadata : {};

  // 1. Batch write Firestore notification documents (400 per commit)
  const uidChunks = chunkArray(uniqueUids, 400);
  for (const chunk of uidChunks) {
    const batch = db.batch();
    for (const uid of chunk) {
      const notifRef = db.collection("users").doc(uid).collection("notifications").doc();
      batch.set(notifRef, {
        title,
        message,
        details,
        type,
        category,
        link,
        source,
        read: false,
        dismissed: false,
        metadata,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }

  let pushSuccessCount = 0;
  let pushFailureCount = 0;

  // 2. Collect FCM tokens across target users and push via multicast
  if (sendPush && getMessaging) {
    try {
      const tokenEntries = [];
      const fetchBatches = chunkArray(uniqueUids, 30);
      for (const uidBatch of fetchBatches) {
        const snaps = await Promise.allSettled(
          uidBatch.map((uid) => db.collection("users").doc(uid).collection("fcmTokens").get()),
        );
        snaps.forEach((res) => {
          if (res.status === "fulfilled" && !res.value.empty) {
            res.value.docs.forEach((docSnap) => {
              const token = docSnap.data()?.token;
              if (typeof token === "string" && token.length > 0) {
                tokenEntries.push({ ref: docSnap.ref, token });
              }
            });
          }
        });
      }

      const tokenBatches = chunkArray(tokenEntries, 500);
      for (const tBatch of tokenBatches) {
        const resp = await getMessaging().sendEachForMulticast({
          tokens: tBatch.map((entry) => entry.token),
          notification: { title, body: message },
          data: { link, category, type, source },
          webpush: {
            headers: { Urgency: "high" },
            notification: {
              title,
              body: message,
              icon: "/logo.png",
              badge: "/plogo.svg",
              tag: `paywaka-${String(category || type || "announcement")}`,
            },
            fcmOptions: {
              link,
            },
          },
        });
        pushSuccessCount += Number(resp?.successCount || 0);
        pushFailureCount += Number(resp?.failureCount || 0);

        const cleanupOps = [];
        resp?.responses?.forEach((r, idx) => {
          if (!r.success && DEAD_FCM_CODES.has(r.error?.code)) {
            cleanupOps.push(tBatch[idx].ref.delete().catch(() => {}));
          }
        });
        if (cleanupOps.length > 0) {
          await Promise.allSettled(cleanupOps);
        }
      }
    } catch (fcmErr) {
      logger?.warn?.("[NotificationService] Bulk FCM dispatch error:", fcmErr?.message || fcmErr);
    }
  }

  return {
    recipientCount: uniqueUids.length,
    pushSuccessCount,
    pushFailureCount,
  };
}
