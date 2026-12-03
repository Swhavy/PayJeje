import { onCall, HttpsError } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import {
  validateAndCanonicalizeEmail,
  computeCanonicalEmailHash,
} from "../emailCanonicalizer.js";
import { getEmailVerificationHtml } from "../emailTemplates.js";

const EMAIL_VERIFY_COOLDOWN_MS = 45 * 1000;
const EMAIL_VERIFY_WINDOW_MS = 60 * 60 * 1000;
const EMAIL_VERIFY_MAX_PER_HOUR = 8;

export function createEmailAuthEndpoints({
  db,
  admin,
  RESEND_API_KEY,
  getResendClient,
  getResendFromAddress,
  getResendReplyTo = () => undefined,
  getPaywakaLogoAttachment,
  resolveSafeAppOrigin,
}) {
  const checkCanonicalEmailAvailability = onCall({ cors: true }, async (request) => {
    const rawEmail = String(request.data?.email || "").trim();
    const emailCheck = validateAndCanonicalizeEmail(rawEmail);

    if (!emailCheck.valid) {
      throw new HttpsError("invalid-argument", emailCheck.message, {
        code: emailCheck.code,
      });
    }

    const callerUid = request.auth?.uid || null;
    const canonicalHash = computeCanonicalEmailHash(emailCheck.canonicalEmail);

    // 1. Atomic canonical lock lookup
    const lockSnap = await db.collection("unique_emails").doc(canonicalHash).get();
    if (lockSnap.exists && lockSnap.data()?.uid && lockSnap.data().uid !== callerUid) {
      throw new HttpsError(
        "already-exists",
        "An account associated with this email address already exists. Please sign in to your existing account.",
        { code: "DUPLICATE_CANONICAL_EMAIL" },
      );
    }

    // 2. Fallback scan against legacy user docs before unique_emails backfill
    const [canonUsers, emailUsers, userEmailUsers] = await Promise.all([
      db.collection("users").where("canonicalEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
      db.collection("users").where("email", "==", emailCheck.canonicalEmail).limit(2).get(),
      db.collection("users").where("userEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
    ]);

    const conflictDoc = [...canonUsers.docs, ...emailUsers.docs, ...userEmailUsers.docs].find(
      (d) => d.id !== callerUid,
    );
    if (conflictDoc) {
      throw new HttpsError(
        "already-exists",
        "An account associated with this email address already exists. Please sign in to your existing account.",
        { code: "DUPLICATE_CANONICAL_EMAIL" },
      );
    }

    // 3. Check Firebase Auth for the canonical primary address as well
    try {
      const existingAuthUser = await admin.auth().getUserByEmail(emailCheck.canonicalEmail);
      if (existingAuthUser && existingAuthUser.uid !== callerUid) {
        throw new HttpsError(
          "already-exists",
          "An account associated with this email address already exists. Please sign in to your existing account.",
          { code: "DUPLICATE_CANONICAL_EMAIL" },
        );
      }
    } catch (authErr) {
      if (authErr instanceof HttpsError) throw authErr;
      if (authErr?.code !== "auth/user-not-found") {
        logger.warn("[EmailCheck] Auth lookup warning:", authErr?.message || authErr);
      }
    }

    return {
      available: true,
      normalizedEmail: emailCheck.normalizedEmail,
      canonicalEmail: emailCheck.canonicalEmail,
    };
  });

  /**
   * Seamlessly reconciles a Google OAuth sign-in / sign-up with any existing
   * PayWaka user account sharing the same canonical email (including email/password
   * users or Gmail dot-alias variants). Preserves the existing user's UID, wallet,
   * referrals, and roles instead of creating duplicate accounts.
   */
  const reconcileGoogleOAuthAccount = onCall({ cors: true }, async (request) => {
    const callerUid = request.auth?.uid;
    if (!callerUid) {
      throw new HttpsError("unauthenticated", "Authentication required to reconcile Google account.");
    }

    let callerRecord = null;
    try {
      callerRecord = await admin.auth().getUser(callerUid);
    } catch (err) {
      throw new HttpsError("not-found", "Authenticated account could not be resolved.");
    }

    const rawEmail = String(callerRecord?.email || request.data?.email || "").trim();
    const emailCheck = validateAndCanonicalizeEmail(rawEmail);
    if (!emailCheck.valid) {
      throw new HttpsError("invalid-argument", emailCheck.message, {
        code: emailCheck.code,
      });
    }

    const canonicalHash = computeCanonicalEmailHash(emailCheck.canonicalEmail);
    const callerProviders = Array.isArray(callerRecord.providerData)
      ? callerRecord.providerData.map((p) => p?.providerId).filter(Boolean)
      : [];
    const hasGoogleProvider = callerProviders.includes("google.com");

    // 1. Check if callerUid already has a Firestore profile
    const callerDocRef = db.collection("users").doc(callerUid);
    const callerDocSnap = await callerDocRef.get();
    if (callerDocSnap.exists) {
      const existingData = callerDocSnap.data() || {};
      await Promise.allSettled([
        db.collection("unique_emails").doc(canonicalHash).set(
          {
            uid: callerUid,
            canonicalEmail: emailCheck.canonicalEmail,
            rawEmail: emailCheck.normalizedEmail,
            domain: emailCheck.canonicalDomain,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        ),
        callerDocRef.set(
          {
            canonicalEmail: existingData.canonicalEmail || emailCheck.canonicalEmail,
            canonicalEmailHash: existingData.canonicalEmailHash || canonicalHash,
            ...(hasGoogleProvider
              ? { authProviders: admin.firestore.FieldValue.arrayUnion("google.com") }
              : {}),
            ...(!existingData.userPhoto && callerRecord.photoURL
              ? { userPhoto: callerRecord.photoURL }
              : {}),
          },
          { merge: true },
        ),
      ]);
      return {
        status: "existing_same_uid",
        uid: callerUid,
        normalizedEmail: emailCheck.normalizedEmail,
        canonicalEmail: emailCheck.canonicalEmail,
      };
    }

    // 2. Locate any existing owner of this canonical email (unique_emails lock, users docs, or Auth primary email)
    let existingUid = null;
    const lockSnap = await db.collection("unique_emails").doc(canonicalHash).get();
    if (lockSnap.exists && lockSnap.data()?.uid && lockSnap.data().uid !== callerUid) {
      existingUid = lockSnap.data().uid;
    }

    if (!existingUid) {
      const [canonUsers, emailUsers, userEmailUsers] = await Promise.all([
        db.collection("users").where("canonicalEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
        db.collection("users").where("email", "==", emailCheck.canonicalEmail).limit(2).get(),
        db.collection("users").where("userEmail", "==", emailCheck.canonicalEmail).limit(2).get(),
      ]);
      const matchDoc = [...canonUsers.docs, ...emailUsers.docs, ...userEmailUsers.docs].find(
        (d) => d.id !== callerUid,
      );
      if (matchDoc) {
        existingUid = matchDoc.id;
      }
    }

    if (!existingUid) {
      try {
        const authPrimary = await admin.auth().getUserByEmail(emailCheck.canonicalEmail);
        if (authPrimary && authPrimary.uid !== callerUid) {
          existingUid = authPrimary.uid;
        }
      } catch (authErr) {
        if (authErr?.code !== "auth/user-not-found") {
          logger.warn("[GoogleReconcile] Auth primary lookup warning:", authErr?.message || authErr);
        }
      }
    }

    // 3. Reconcile transient Google Auth UID into the existing PayWaka user account
    if (existingUid && existingUid !== callerUid) {
      if (!callerRecord.emailVerified && !hasGoogleProvider) {
        throw new HttpsError(
          "failed-precondition",
          "Your Google email must be verified before linking to an existing PayWaka account.",
        );
      }

      let existingAuth = null;
      try {
        existingAuth = await admin.auth().getUser(existingUid);
      } catch (lookupErr) {
        logger.warn("[GoogleReconcile] Existing Auth UID lookup failed:", lookupErr?.message || lookupErr);
      }

      // Delete transient Auth user first so no orphaned duplicate UID remains
      await admin.auth().deleteUser(callerUid).catch((delErr) => {
        logger.warn("[GoogleReconcile] Transient Auth delete warning:", delErr?.message || delErr);
      });

      if (existingAuth) {
        const authUpdates = {};
        if (!existingAuth.emailVerified) authUpdates.emailVerified = true;
        if (!existingAuth.displayName && callerRecord.displayName) {
          authUpdates.displayName = callerRecord.displayName;
        }
        if (!existingAuth.photoURL && callerRecord.photoURL) {
          authUpdates.photoURL = callerRecord.photoURL;
        }
        if (Object.keys(authUpdates).length > 0) {
          await admin.auth().updateUser(existingUid, authUpdates).catch((updErr) => {
            logger.warn("[GoogleReconcile] Auth update warning:", updErr?.message || updErr);
          });
        }
      }

      const existingUserRef = db.collection("users").doc(existingUid);
      const existingUserSnap = await existingUserRef.get();
      const existingUserData = existingUserSnap.exists ? existingUserSnap.data() || {} : {};

      const rawName = String(callerRecord.displayName || "").trim();
      const nameParts = rawName.split(/\s+/).filter(Boolean);

      await Promise.allSettled([
        db.collection("unique_emails").doc(canonicalHash).set(
          {
            uid: existingUid,
            canonicalEmail: emailCheck.canonicalEmail,
            rawEmail: existingUserData.userEmail || emailCheck.normalizedEmail,
            domain: emailCheck.canonicalDomain,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        ),
        existingUserRef.set(
          {
            canonicalEmail: emailCheck.canonicalEmail,
            canonicalEmailHash: canonicalHash,
            authProviders: admin.firestore.FieldValue.arrayUnion("google.com"),
            ...(!existingUserData.userPhoto && callerRecord.photoURL
              ? { userPhoto: callerRecord.photoURL }
              : {}),
            ...(!existingUserData.firstName && nameParts[0] ? { firstName: nameParts[0] } : {}),
            ...(!existingUserData.lastName && nameParts.length > 1
              ? { lastName: nameParts.slice(1).join(" ") }
              : {}),
            lastLogin: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        ),
        db.collection("admin_audit_logs").add({
          action: "GOOGLE_OAUTH_RECONCILED_EXISTING_ACCOUNT",
          targetUid: existingUid,
          reconciledFromUid: callerUid,
          canonicalEmailHash: canonicalHash,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }),
      ]);

      const customToken = await admin.auth().createCustomToken(existingUid, {
        reconciledProvider: "google.com",
      });

      return {
        status: "reconciled_existing",
        uid: existingUid,
        customToken,
        normalizedEmail: emailCheck.normalizedEmail,
        canonicalEmail: emailCheck.canonicalEmail,
      };
    }

    // 4. Brand-new Google user: safe to initialize users/{callerUid}
    return {
      status: "new_user",
      uid: callerUid,
      normalizedEmail: emailCheck.normalizedEmail,
      canonicalEmail: emailCheck.canonicalEmail,
      canonicalHash,
    };
  });

  const requestEmailVerification = onCall(
    { cors: true, secrets: [RESEND_API_KEY] },
    async (request) => {
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError(
          "unauthenticated",
          "Please sign in before requesting an email verification link.",
        );
      }

      const userRecord = await admin.auth().getUser(uid);
      if (!userRecord?.email) {
        throw new HttpsError(
          "failed-precondition",
          "This account does not have an email address attached.",
        );
      }

      if (userRecord.emailVerified) {
        return { status: "already_verified" };
      }

      const emailCheck = validateAndCanonicalizeEmail(userRecord.email, {
        allowPlusInCanonicalLookup: true,
      });
      if (!emailCheck.valid && emailCheck.code === "DISPOSABLE_EMAIL_FORBIDDEN") {
        throw new HttpsError("invalid-argument", emailCheck.message, {
          code: emailCheck.code,
        });
      }

      const nowMs = Date.now();
      const rateRef = db.collection("email_verification_rate_limits").doc(uid);
      const rateSnap = await rateRef.get();
      const rateData = rateSnap.exists ? rateSnap.data() || {} : {};

      const lastSentAt = Number(rateData.lastSentAt || 0);
      if (lastSentAt && nowMs - lastSentAt < EMAIL_VERIFY_COOLDOWN_MS) {
        const waitSec = Math.max(
          1,
          Math.ceil((EMAIL_VERIFY_COOLDOWN_MS - (nowMs - lastSentAt)) / 1000),
        );
        throw new HttpsError(
          "resource-exhausted",
          `Please wait ${waitSec}s before requesting another verification email.`,
        );
      }

      const recentTimestamps = (
        Array.isArray(rateData.recentTimestamps) ? rateData.recentTimestamps : []
      ).filter((ts) => Number.isFinite(Number(ts)) && nowMs - Number(ts) < EMAIL_VERIFY_WINDOW_MS);

      if (recentTimestamps.length >= EMAIL_VERIFY_MAX_PER_HOUR) {
        throw new HttpsError(
          "resource-exhausted",
          "Too many verification emails requested. Please try again in an hour.",
        );
      }

      recentTimestamps.push(nowMs);
      await rateRef.set(
        {
          uid,
          email: userRecord.email,
          lastSentAt: nowMs,
          recentTimestamps,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      const userSnap = await db.collection("users").doc(uid).get().catch(() => null);
      const userData = userSnap?.exists ? userSnap.data() || {} : {};
      const displayName =
        userData.firstName ||
        userData.userName ||
        userRecord.displayName ||
        userRecord.email.split("@")[0] ||
        "there";

      const appOrigin = resolveSafeAppOrigin(
        request.data?.origin || request.rawRequest?.headers?.origin,
      );
      const firebaseVerifyLink = await admin
        .auth()
        .generateEmailVerificationLink(userRecord.email, {
          url: `${appOrigin}/auth/login`,
        });
      const parsedLink = new URL(firebaseVerifyLink);
      const oobCode = parsedLink.searchParams.get("oobCode");
      if (!oobCode) {
        throw new HttpsError("internal", "Unable to generate verification token.");
      }

      const inAppVerifyUrl = `${appOrigin}/auth/action?mode=verifyEmail&oobCode=${encodeURIComponent(
        oobCode,
      )}`;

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
          logger.error("[EmailVerify] Sender configuration error:", fromErr?.message || fromErr);
          throw new HttpsError(
            "failed-precondition",
            "Email sender (RESEND_FROM_EMAIL) is not configured.",
          );
        }

        if (fromAddress) {
          const replyTo = getResendReplyTo();
          const { error } = await resend.emails.send({
            from: fromAddress,
            ...(replyTo ? { replyTo } : {}),
            to: userRecord.email,
            subject: "Verify your PayWaka email address",
            text: [
              `Welcome ${displayName}!`,
              "",
              "Please verify your PayWaka email address using the link below so we know this account belongs to you.",
              "",
              `Verify Email: ${inAppVerifyUrl}`,
              "",
              `Account Email: ${userRecord.email}`,
              `Requested At: ${requestTime} (WAT)`,
              "",
              "Next step: After verifying your email, complete a quick BVN identity check inside PayWaka to issue your virtual bank account number (required under CBN rules).",
              "",
              "If you did not create a PayWaka account with this email, you can ignore this message. PayWaka will never ask for your PIN, password, or OTP.",
            ].join("\n"),
            html: getEmailVerificationHtml({
              displayName,
              email: userRecord.email,
              verificationUrl: inAppVerifyUrl,
              requestTime,
            }),
            attachments: [getPaywakaLogoAttachment()],
          });

          if (error) {
            logger.error("[EmailVerify] Resend error:", error);
            if (!isEmulator) {
              throw new HttpsError(
                "unavailable",
                "Unable to send verification email right now. Please try again shortly.",
              );
            }
          }
        }
      } else if (!isEmulator) {
        throw new HttpsError("failed-precondition", "Email delivery service is not configured.");
      }

      if (isEmulator) {
        logger.info(`[EmailVerify Emulator Link] ${userRecord.email} -> ${inAppVerifyUrl}`);
      }

      return {
        status: "sent",
        cooldownSeconds: Math.ceil(EMAIL_VERIFY_COOLDOWN_MS / 1000),
      };
    },
  );

  return {
    checkCanonicalEmailAvailability,
    reconcileGoogleOAuthAccount,
    requestEmailVerification,
  };
}
