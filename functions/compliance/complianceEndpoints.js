import { onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";

export function createComplianceEndpoints({
  ENFORCE_APP_CHECK,
  KYC_HASH_PEPPER_SECRET,
  RESEND_API_KEY,
  FLW_MSECRET_KEY_SECRET = null,
  ALL_PIN_SECRETS,
  verifyAdmin,
  getKycUpgradeService,
  getAccountClosureService,
  getMonitoringService,
  getSanctionsService,
}) {
  const COMPLIANCE_REVIEW_SECRETS = [
    RESEND_API_KEY,
    ...(FLW_MSECRET_KEY_SECRET ? [FLW_MSECRET_KEY_SECRET] : []),
  ];
  const submitKycUpgradeRequest = onCall(
    {
      cors: true,
      enforceAppCheck: ENFORCE_APP_CHECK,
      secrets: [KYC_HASH_PEPPER_SECRET],
    },
    async (request) => {
      return await getKycUpgradeService().submitKycUpgradeRequestCore({
        uid: request.auth?.uid,
        payload: request.data || {},
      });
    },
  );

  const getMyKycUpgradeStatus = onCall({ cors: true }, async (request) => {
    return await getKycUpgradeService().getMyKycUpgradeStatusCore({
      uid: request.auth?.uid,
    });
  });

  const adminListKycUpgradeRequests = onCall({ cors: true }, async (request) => {
    await verifyAdmin(request, "compliance:read");
    return await getKycUpgradeService().adminListKycUpgradeRequestsCore({
      statusFilter: request.data?.statusFilter,
      limitCount: request.data?.limitCount,
    });
  });

  const adminReviewKycUpgrade = onCall(
    {
      cors: true,
      secrets: COMPLIANCE_REVIEW_SECRETS,
    },
    async (request) => {
      const adminUid = await verifyAdmin(request, "compliance:manage");
      return await getKycUpgradeService().adminReviewKycUpgradeCore({
        adminUid,
        adminRole: request._adminAuth?.adminRole,
        requestId: request.data?.requestId,
        decision: request.data?.decision,
        note: request.data?.note,
      });
    },
  );

  const requestAccountClosure = onCall(
    {
      cors: true,
      enforceAppCheck: ENFORCE_APP_CHECK,
      secrets: [...ALL_PIN_SECRETS, RESEND_API_KEY],
    },
    async (request) => {
      return await getAccountClosureService().requestAccountClosureCore({
        uid: request.auth?.uid,
        payload: request.data || {},
      });
    },
  );

  const recordAuthDeviceSession = onCall(
    {
      cors: true,
      secrets: [KYC_HASH_PEPPER_SECRET],
    },
    async (request) => {
      return await getMonitoringService().recordAuthDeviceSessionCore({
        uid: request.auth?.uid,
        installId: request.data?.installId,
        userAgent:
          request.data?.userAgent || request.rawRequest?.headers?.["user-agent"] || "",
        isInitialSignup: Boolean(request.data?.isInitialSignup),
      });
    },
  );

  const adminListComplianceFlags = onCall({ cors: true }, async (request) => {
    await verifyAdmin(request, "compliance:read");
    return await getMonitoringService().adminListComplianceFlagsCore({
      statusFilter: request.data?.statusFilter,
      typeFilter: request.data?.typeFilter,
      limitCount: request.data?.limitCount,
    });
  });

  const adminCloseComplianceFlag = onCall({ cors: true }, async (request) => {
    const adminUid = await verifyAdmin(request, "compliance:manage");
    return await getMonitoringService().adminCloseComplianceFlagCore({
      adminUid,
      adminRole: request._adminAuth?.adminRole,
      flagId: request.data?.flagId,
      note: request.data?.note,
    });
  });

  const dailyPassThroughMonitoring = onSchedule(
    {
      schedule: "0 2 * * *",
      timeZone: "Africa/Lagos",
    },
    async () => {
      return await getMonitoringService().runPassThroughMonitoringCore();
    },
  );

  const weeklyComplianceReviewDigest = onSchedule(
    {
      schedule: "0 9 * * 1",
      timeZone: "Africa/Lagos",
      secrets: [RESEND_API_KEY],
    },
    async () => {
      return await getMonitoringService().weeklyComplianceReviewDigestCore();
    },
  );

  const quarterlySanctionsRescreen = onSchedule(
    {
      schedule: "0 3 1 */3 *",
      timeZone: "Africa/Lagos",
      secrets: [KYC_HASH_PEPPER_SECRET, RESEND_API_KEY],
    },
    async () => {
      return await getSanctionsService().runQuarterlySanctionsRescreenCore();
    },
  );

  return {
    submitKycUpgradeRequest,
    getMyKycUpgradeStatus,
    adminListKycUpgradeRequests,
    adminReviewKycUpgrade,
    requestAccountClosure,
    recordAuthDeviceSession,
    adminListComplianceFlags,
    adminCloseComplianceFlag,
    dailyPassThroughMonitoring,
    weeklyComplianceReviewDigest,
    quarterlySanctionsRescreen,
  };
}
