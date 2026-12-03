import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { dispatchBulkNotifications } from "../notificationService.js";
import { validateAndCanonicalizeEmail } from "../emailCanonicalizer.js";

export function createAdminAndPadiEndpoints({
  db,
  admin,
  logger,
  ENFORCE_APP_CHECK,
  RESEND_API_KEY,
  FLW_MSECRET_KEY_SECRET = null,
  CLUBKONNECT_API_KEY_SECRET = null,
  verifyAdmin,
  getAdminService,
  getPadiService,
  getMessaging,
}) {
  const PADI_RUNTIME_SECRETS = [
    RESEND_API_KEY,
    ...(FLW_MSECRET_KEY_SECRET ? [FLW_MSECRET_KEY_SECRET] : []),
    ...(CLUBKONNECT_API_KEY_SECRET ? [CLUBKONNECT_API_KEY_SECRET] : []),
  ];
  async function assertAdminCaller(request, requiredPermission = "notifications:send") {
    return await verifyAdmin(request, requiredPermission);
  }

  const adminSendNotification = onCall({ cors: true }, async (request) => {
    const adminUid = await assertAdminCaller(request);
    const {
      targetMode = "all",
      targetIdentifier = "",
      title = "",
      message = "",
      type = "info",
      details = "",
      link = "/Notifications",
      sendPush = true,
      testToSelf = false,
    } = request.data || {};

    const cleanTitle = String(title || "").trim();
    const cleanMessage = String(message || "").trim();
    const cleanDetails = String(details || "").trim();
    const cleanType = ["info", "success", "alert", "promo"].includes(String(type))
      ? String(type)
      : "info";
    const cleanLink = String(link || "/Notifications").trim();
    const isSelfTest = Boolean(testToSelf);
    const resolvedMode = isSelfTest ? "single" : targetMode;

    if (!cleanTitle || cleanTitle.length > 80) {
      throw new HttpsError("invalid-argument", "Notification title is required (1–80 characters).");
    }
    if (!cleanMessage || cleanMessage.length > 500) {
      throw new HttpsError("invalid-argument", "Notification message is required (1–500 characters).");
    }
    if (cleanDetails.length > 300) {
      throw new HttpsError("invalid-argument", "Optional details must be 300 characters or fewer.");
    }
    if (cleanLink && !cleanLink.startsWith("/")) {
      throw new HttpsError("invalid-argument", "Deep-link path must start with '/'.");
    }
    if (!isSelfTest && !["single", "all", "marketing_opted_in"].includes(targetMode)) {
      throw new HttpsError("invalid-argument", "Invalid targetMode.");
    }

    let targetUids = [];
    if (isSelfTest) {
      targetUids = [adminUid];
    } else if (targetMode === "single") {
      const ident = String(targetIdentifier || "").trim();
      if (!ident) {
        throw new HttpsError("invalid-argument", "Please provide a recipient email or UID.");
      }
      if (ident.includes("@")) {
        const lowerIdent = ident.toLowerCase();
        const canonAttempt = validateAndCanonicalizeEmail(lowerIdent, {
          allowPlusInCanonicalLookup: true,
        });
        let userSnap = await db.collection("users").where("userEmail", "==", ident).limit(1).get();
        if (userSnap.empty && lowerIdent !== ident) {
          userSnap = await db.collection("users").where("userEmail", "==", lowerIdent).limit(1).get();
        }
        if (userSnap.empty && canonAttempt.valid) {
          userSnap = await db
            .collection("users")
            .where("canonicalEmail", "==", canonAttempt.canonicalEmail)
            .limit(1)
            .get();
        }
        if (userSnap.empty) {
          userSnap = await db.collection("users").where("email", "==", lowerIdent).limit(1).get();
        }
        if (userSnap.empty) {
          throw new HttpsError("not-found", `No user found matching email "${ident}".`);
        }
        targetUids = [userSnap.docs[0].id];
      } else {
        const uidSnap = await db.collection("users").doc(ident).get();
        if (!uidSnap.exists) {
          throw new HttpsError("not-found", `No user found with UID "${ident}".`);
        }
        targetUids = [uidSnap.id];
      }
    } else if (targetMode === "marketing_opted_in") {
      const snap = await db.collection("users").get();
      targetUids = snap.docs
        .filter((d) => {
          const data = d.data() || {};
          const optedIn = data.marketingOptIn === true || data.marketingEmails === true;
          return optedIn && data.notificationsEnabled !== false;
        })
        .map((d) => d.id);
    } else {
      const snap = await db.collection("users").get();
      targetUids = snap.docs.map((d) => d.id);
    }

    if (targetUids.length === 0) {
      throw new HttpsError("failed-precondition", "No matching recipients found for this audience.");
    }

    const campaignRef = db.collection("admin_notification_campaigns").doc();
    const dispatchStats = await dispatchBulkNotifications({
      db,
      admin,
      getMessaging,
      logger,
      targetUids,
      sendPush: Boolean(sendPush),
      payload: {
        title: cleanTitle,
        message: cleanMessage,
        details: cleanDetails,
        type: cleanType,
        category: cleanType === "promo" ? "promo" : "announcement",
        link: cleanLink || "/Notifications",
        source: "admin",
        metadata: {
          campaignId: campaignRef.id,
          sentBy: adminUid,
          targetMode: isSelfTest ? "self_test" : resolvedMode,
        },
      },
    });

    await Promise.all([
      campaignRef.set({
        title: cleanTitle,
        message: cleanMessage,
        details: cleanDetails,
        type: cleanType,
        link: cleanLink || "/Notifications",
        targetMode: isSelfTest ? "self_test" : resolvedMode,
        targetIdentifier: isSelfTest
          ? adminUid
          : targetMode === "single"
            ? String(targetIdentifier).trim()
            : null,
        sendPush: Boolean(sendPush),
        recipientCount: dispatchStats.recipientCount,
        pushSuccessCount: dispatchStats.pushSuccessCount,
        pushFailureCount: dispatchStats.pushFailureCount,
        sentBy: adminUid,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }),
      db.collection("admin_audit_logs").add({
        action: isSelfTest ? "ADMIN_TEST_PUSH" : "ADMIN_SEND_NOTIFICATION",
        adminUid,
        campaignId: campaignRef.id,
        targetMode: isSelfTest ? "self_test" : resolvedMode,
        recipientCount: dispatchStats.recipientCount,
        title: cleanTitle,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }),
    ]);

    return {
      status: "success",
      campaignId: campaignRef.id,
      ...dispatchStats,
    };
  });

  const adminGetNotificationHistory = onCall({ cors: true }, async (request) => {
    await assertAdminCaller(request);
    const snap = await db
      .collection("admin_notification_campaigns")
      .orderBy("createdAt", "desc")
      .limit(25)
      .get();

    const campaigns = snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        ...data,
        createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
      };
    });

    return { status: "success", campaigns };
  });

  const padiChat = onCall(
    {
      cors: true,
      enforceAppCheck: ENFORCE_APP_CHECK,
      secrets: PADI_RUNTIME_SECRETS,
    },
    async (request) => {
      return await getPadiService().padiChatCore({
        uid: request.auth?.uid,
        data: request.data || {},
      });
    },
  );

  const openDispute = onCall(
    {
      cors: true,
      enforceAppCheck: ENFORCE_APP_CHECK,
      secrets: PADI_RUNTIME_SECRETS,
    },
    async (request) => {
      return await getPadiService().openDisputeCore({
        uid: request.auth?.uid,
        data: request.data || {},
      });
    },
  );

  const recheckPendingDisputes = onSchedule(
    {
      schedule: "every 15 minutes",
      timeZone: "Africa/Lagos",
      secrets: PADI_RUNTIME_SECRETS,
    },
    async () => {
      return await getPadiService().recheckPendingDisputesCore();
    },
  );

  const onDisputeEscalated = onDocumentWritten(
    "disputes/{disputeId}",
    async (event) => {
      return await getPadiService().onDisputeEscalatedCore({
        disputeId: event.params.disputeId,
        beforeData: event.data?.before?.data() || null,
        afterData: event.data?.after?.data() || null,
      });
    },
  );

  const adminResolveDispute = onCall(
    {
      cors: true,
      secrets: PADI_RUNTIME_SECRETS,
    },
    async (request) => {
      const adminUid = await verifyAdmin(request, "disputes:resolve");
      return await getPadiService().adminResolveDisputeCore({
        adminUid,
        data: request.data || {},
      });
    },
  );

  const adminListDisputes = onCall(
    { cors: true },
    async (request) => {
      await verifyAdmin(request, "disputes:read");
      return await getPadiService().adminListDisputesCore(request.data || {});
    },
  );

  const submitFeedback = onCall(
    {
      cors: true,
      enforceAppCheck: ENFORCE_APP_CHECK,
    },
    async (request) => {
      return await getPadiService().submitFeedbackCore({
        uid: request.auth?.uid,
        data: request.data || {},
      });
    },
  );

  const adminListFeedback = onCall(
    { cors: true },
    async (request) => {
      await verifyAdmin(request, "disputes:read");
      return await getPadiService().adminListFeedbackCore(request.data || {});
    },
  );

  const adminUpdateFeedbackStatus = onCall(
    { cors: true },
    async (request) => {
      const adminUid = await verifyAdmin(request, "disputes:resolve");
      return await getPadiService().adminUpdateFeedbackStatusCore({
        adminUid,
        data: request.data || {},
      });
    },
  );

  const weeklyDisputeReport = onSchedule(
    {
      schedule: "0 8 * * 1",
      timeZone: "Africa/Lagos",
      secrets: [RESEND_API_KEY],
    },
    async () => {
      return await getPadiService().weeklyDisputeReportCore();
    },
  );

  const adminGetUserDetail = onCall({ cors: true }, async (request) => {
    await verifyAdmin(request, "users:read");
    return await getAdminService().adminGetUserDetailCore({
      targetUid: request.data?.targetUid,
    });
  });

  const adminSetUserRestrictions = onCall({ cors: true }, async (request) => {
    const adminUid = await verifyAdmin(request);
    return await getAdminService().adminSetUserRestrictionsCore({
      adminUid,
      adminRole: request._adminAuth?.adminRole,
      data: request.data || {},
    });
  });

  const adminGetReconciliationQueue = onCall({ cors: true }, async (request) => {
    await verifyAdmin(request, "reconciliation:read");
    return await getAdminService().adminGetReconciliationQueueCore();
  });

  const adminListAdmins = onCall({ cors: true }, async (request) => {
    await verifyAdmin(request, "team:manage");
    return await getAdminService().adminListAdminsCore();
  });

  const adminGrantRole = onCall(
    { cors: true, secrets: [RESEND_API_KEY] },
    async (request) => {
      const adminUid = await verifyAdmin(request, "team:manage");
      return await getAdminService().adminGrantRoleCore({
        adminUid,
        data: request.data || {},
      });
    },
  );

  const adminRevokeRole = onCall({ cors: true }, async (request) => {
    const adminUid = await verifyAdmin(request, "team:manage");
    return await getAdminService().adminRevokeRoleCore({
      adminUid,
      data: request.data || {},
    });
  });

  const adminGetPlatformSettings = onCall({ cors: true }, async (request) => {
    await verifyAdmin(request, "settings:read");
    return await getAdminService().adminGetPlatformSettingsCore();
  });

  const adminUpdatePlatformSettings = onCall({ cors: true }, async (request) => {
    const adminUid = await verifyAdmin(request, "settings:write");
    return await getAdminService().adminUpdatePlatformSettingsCore({
      adminUid,
      data: request.data || {},
    });
  });

  return {
    adminSendNotification,
    adminGetNotificationHistory,
    padiChat,
    openDispute,
    recheckPendingDisputes,
    onDisputeEscalated,
    adminResolveDispute,
    adminListDisputes,
    submitFeedback,
    adminListFeedback,
    adminUpdateFeedbackStatus,
    weeklyDisputeReport,
    adminGetUserDetail,
    adminSetUserRestrictions,
    adminGetReconciliationQueue,
    adminListAdmins,
    adminGrantRole,
    adminRevokeRole,
    adminGetPlatformSettings,
    adminUpdatePlatformSettings,
  };
}
