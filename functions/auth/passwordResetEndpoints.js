import crypto from "node:crypto";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {
  getPasswordResetEmailHtml,
  getPasswordChangedEmailHtml,
} from "../emailTemplates.js";

const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
const PASSWORD_RESET_WINDOW_MS = 60 * 60 * 1000;
const PASSWORD_RESET_MAX_PER_HOUR = 5;

export function createPasswordResetEndpoints({
  db,
  admin,
  RESEND_API_KEY,
  getResendClient,
  getResendFromAddress,
  getResendReplyTo = () => undefined,
  getPaywakaLogoAttachment,
  resolveSafeAppOrigin,
  notifyUserSafe,
}) {
  const requestPasswordResetEmail = onCall(
    { cors: true, secrets: [RESEND_API_KEY] },
    async (request) => {
      const rawEmail = String(request.data?.email || "").trim().toLowerCase();
      const portal =
        String(request.data?.portal || "customer").toLowerCase() === "merchant"
          ? "merchant"
          : "customer";

      if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        throw new HttpsError(
          "invalid-argument",
          "Please enter a valid email address.",
        );
      }

      const nowMs = Date.now();
      const emailHash = crypto.createHash("sha256").update(rawEmail).digest("hex");
      const rateRef = db.collection("password_reset_rate_limits").doc(emailHash);
      const rateSnap = await rateRef.get();
      const rateData = rateSnap.exists ? rateSnap.data() || {} : {};

      const lastRequestedAt = Number(rateData.lastRequestedAt || 0);
      if (lastRequestedAt && nowMs - lastRequestedAt < PASSWORD_RESET_COOLDOWN_MS) {
        const waitSec = Math.max(
          1,
          Math.ceil((PASSWORD_RESET_COOLDOWN_MS - (nowMs - lastRequestedAt)) / 1000),
        );
        throw new HttpsError(
          "resource-exhausted",
          `Please wait ${waitSec}s before requesting another recovery email.`,
        );
      }

      const recentTimestamps = (
        Array.isArray(rateData.recentTimestamps) ? rateData.recentTimestamps : []
      ).filter((ts) => Number.isFinite(Number(ts)) && nowMs - Number(ts) < PASSWORD_RESET_WINDOW_MS);

      if (recentTimestamps.length >= PASSWORD_RESET_MAX_PER_HOUR) {
        throw new HttpsError(
          "resource-exhausted",
          "Too many recovery attempts for this email. Please try again in an hour.",
        );
      }

      recentTimestamps.push(nowMs);
      await rateRef.set(
        {
          lastRequestedAt: nowMs,
          recentTimestamps,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      let userRecord = null;
      try {
        userRecord = await admin.auth().getUserByEmail(rawEmail);
      } catch (lookupErr) {
        if (lookupErr?.code === "auth/user-not-found") {
          // Anti-enumeration: uniform delay and identical success shape
          await new Promise((resolve) => setTimeout(resolve, 120));
          logger.info(`[PasswordReset] Recovery requested for unregistered email hash ${emailHash.slice(0, 12)}`);
          return { status: "sent", cooldownSeconds: 60 };
        }
        throw lookupErr;
      }

      if (userRecord.disabled) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return { status: "sent", cooldownSeconds: 60 };
      }

      const providerIds = (userRecord.providerData || []).map((p) => p.providerId);
      const isGoogleOnly =
        providerIds.includes("google.com") && !providerIds.includes("password");

      const userSnap = await db.collection("users").doc(userRecord.uid).get().catch(() => null);
      const userData = userSnap?.exists ? userSnap.data() || {} : {};
      const displayName =
        userData.firstName ||
        userData.userName ||
        userRecord.displayName ||
        rawEmail.split("@")[0] ||
        "there";

      const appOrigin = resolveSafeAppOrigin(
        request.data?.origin || request.rawRequest?.headers?.origin,
      );
      const firebaseResetLink = await admin.auth().generatePasswordResetLink(rawEmail);
      const parsedFirebaseLink = new URL(firebaseResetLink);
      const oobCode = parsedFirebaseLink.searchParams.get("oobCode");
      if (!oobCode) {
        throw new HttpsError("internal", "Unable to generate a secure reset token.");
      }

      const inAppResetUrl = `${appOrigin}/auth/reset-password?mode=resetPassword&oobCode=${encodeURIComponent(
        oobCode,
      )}&portal=${encodeURIComponent(portal)}`;

      await rateRef.set(
        {
          uid: userRecord.uid,
          lastResetRequestedAt: nowMs,
          portal,
          appOrigin,
        },
        { merge: true },
      );

      const requestTime = new Date().toLocaleString("en-GB", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
      });

      const resend = getResendClient();
      const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";

      if (resend) {
        let fromAddress = null;
        try {
          fromAddress = getResendFromAddress();
        } catch (fromErr) {
          logger.error("[PasswordReset] Sender configuration error:", fromErr?.message || fromErr);
          throw new HttpsError(
            "failed-precondition",
            "Email sender (RESEND_FROM_EMAIL) is not configured.",
          );
        }

        if (fromAddress) {
          const replyTo = getResendReplyTo();
          try {
            const { error } = await resend.emails.send({
              from: fromAddress,
              ...(replyTo ? { replyTo } : {}),
              to: rawEmail,
              subject: "Reset your PayWaka password",
              text: [
                `Hi ${displayName},`,
                "",
                `We received a request to reset your ${portal === "merchant" ? "PayWaka Merchant Portal" : "PayWaka"} password.`,
                isGoogleOnly
                  ? "Your account currently uses Google Sign-In; completing this reset also sets an email password."
                  : "",
                "",
                `Reset Password: ${inAppResetUrl}`,
                "",
                `Account: ${rawEmail}`,
                `Requested At: ${requestTime} (WAT)`,
                "",
                "If you didn't request a password reset, you can safely ignore this email. PayWaka will never ask for your password, OTP, or 4-digit Transaction PIN.",
              ]
                .filter((line) => line !== "")
                .join("\n"),
              html: getPasswordResetEmailHtml({
                displayName,
                email: rawEmail,
                resetUrl: inAppResetUrl,
                requestTime,
                isGoogleOnly,
                portal,
              }),
              attachments: [getPaywakaLogoAttachment()],
            });
            if (error) {
              logger.error("[PasswordReset] Resend returned error:", error);
              if (!isEmulator) {
                throw new HttpsError(
                  "unavailable",
                  "Unable to send recovery email right now. Please try again shortly.",
                );
              }
            }
          } catch (mailErr) {
            if (mailErr instanceof HttpsError) throw mailErr;
            logger.error("[PasswordReset] Email dispatch failed:", mailErr);
            if (!isEmulator) {
              throw new HttpsError(
                "unavailable",
                "Unable to send recovery email right now. Please try again shortly.",
              );
            }
          }
        }
      } else if (!isEmulator) {
        throw new HttpsError(
          "failed-precondition",
          "Email delivery service is not configured.",
        );
      }

      if (isEmulator) {
        logger.info(`[PasswordReset Emulator Link] ${rawEmail} -> ${inAppResetUrl}`);
      }

      return { status: "sent", cooldownSeconds: 60 };
    },
  );

  const notifyPasswordResetCompleted = onCall(
    { cors: true, secrets: [RESEND_API_KEY] },
    async (request) => {
      const rawEmail = String(request.data?.email || "").trim().toLowerCase();
      if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        return { status: "ignored" };
      }

      const emailHash = crypto.createHash("sha256").update(rawEmail).digest("hex");
      const rateRef = db.collection("password_reset_rate_limits").doc(emailHash);
      const rateSnap = await rateRef.get();
      if (!rateSnap.exists) {
        return { status: "ignored" };
      }

      const rateData = rateSnap.data() || {};
      const uid = rateData.uid;
      const lastResetRequestedAt = Number(rateData.lastResetRequestedAt || 0);
      const alreadyNotifiedAt = Number(rateData.completionNotifiedForRequestAt || 0);

      if (
        !uid ||
        !lastResetRequestedAt ||
        Date.now() - lastResetRequestedAt > 90 * 60 * 1000 ||
        alreadyNotifiedAt === lastResetRequestedAt
      ) {
        return { status: "ignored" };
      }

      await rateRef.set(
        {
          completionNotifiedForRequestAt: lastResetRequestedAt,
          completedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      const userSnap = await db.collection("users").doc(uid).get().catch(() => null);
      const userData = userSnap?.exists ? userSnap.data() || {} : {};
      const displayName = userData.firstName || userData.userName || "there";
      const appOrigin = resolveSafeAppOrigin(rateData.appOrigin);
      const loginPath = rateData.portal === "merchant" ? "/merchant/login" : "/auth/login";
      const loginUrl = `${appOrigin}${loginPath}`;

      await Promise.allSettled([
        notifyUserSafe({
          uid,
          title: "Account Password Reset",
          message:
            "Your PayWaka account password was recently changed. If this wasn't you, secure your account immediately.",
          type: "alert",
          category: "security",
          details: "Password reset completed via recovery link",
          link: "/settings",
          sendPush: true,
        }),
        db.collection("admin_audit_logs").doc().set({
          uid,
          action: "PASSWORD_RESET_COMPLETED",
          timestamp: admin.firestore.FieldValue.serverTimestamp(),
        }),
      ]);

      const resend = getResendClient();
      if (resend) {
        const fromAddress = getResendFromAddress();
        if (fromAddress) {
          const replyTo = getResendReplyTo();
          const eventTime = new Date().toLocaleString("en-GB", {
            timeZone: "Africa/Lagos",
            dateStyle: "medium",
            timeStyle: "short",
          });
          await resend.emails
            .send({
              from: fromAddress,
              ...(replyTo ? { replyTo } : {}),
              to: rawEmail,
              subject: "Your PayWaka password was changed",
              text: [
                `Hi ${displayName},`,
                "",
                "Your PayWaka account password was just changed.",
                "",
                `Account: ${rawEmail}`,
                `Completed At: ${eventTime} (WAT)`,
                "Status: Completed • 2FA & PIN Preserved",
                "",
                `Sign In to PayWaka: ${loginUrl}`,
                "",
                "Didn't make this change? Reset your password immediately and contact PayWaka Support.",
              ].join("\n"),
              html: getPasswordChangedEmailHtml({
                displayName,
                email: rawEmail,
                eventTime,
                loginUrl,
              }),
              attachments: [getPaywakaLogoAttachment()],
            })
            .catch((err) => {
              logger.warn("[PasswordReset] Confirmation email warning:", err?.message || err);
            });
        }
      }

      return { status: "notified" };
    },
  );

  return {
    requestPasswordResetEmail,
    notifyPasswordResetCompleted,
  };
}
