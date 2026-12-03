import fs from "node:fs";

/**
 * Branded PayWaka 3A Obsidian Emerald HTML email templates for account recovery.
 */

export const PAYWAKA_LOGO_CID = "paywaka-logo";

let cachedLogoBuffer = null;

function getPaywakaLogoBuffer() {
  if (!cachedLogoBuffer) {
    const logoUrl = new URL("./assets/paywaka-logo-email.png", import.meta.url);
    cachedLogoBuffer = fs.readFileSync(logoUrl);
  }
  return cachedLogoBuffer;
}

export function getPaywakaLogoAttachment() {
  return {
    filename: "paywaka-logo.png",
    content: getPaywakaLogoBuffer(),
    contentType: "image/png",
    contentId: PAYWAKA_LOGO_CID,
  };
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Formats a fallback URL for display in HTML email bodies without triggering
 * automatic linkification by Gmail/Apple Mail/Outlook (so tracking wrappers or
 * client link-rewrite cannot hijack the copyable text).
 */
export function formatNonAutoLinkedUrl(rawUrl) {
  const clean = String(rawUrl ?? "");
  const protoIdx = clean.indexOf("://");
  if (protoIdx === -1) {
    return escapeHtml(clean);
  }
  const scheme = clean.slice(0, protoIdx);
  const afterScheme = clean.slice(protoIdx + 3);
  const slashIdx = afterScheme.indexOf("/");
  const host = slashIdx === -1 ? afterScheme : afterScheme.slice(0, slashIdx);
  const rest = slashIdx === -1 ? "" : afterScheme.slice(slashIdx);
  const brokenHost = escapeHtml(host).replace(/\./g, "<span>.</span>");
  return `${escapeHtml(scheme)}<span>:</span><span>//</span>${brokenHost}${escapeHtml(rest)}`;
}

function buildEmailHeader(subtitle, logoSrc = `cid:${PAYWAKA_LOGO_CID}`) {
  return `
    <tr>
      <td align="center" style="padding-bottom:26px;">
        <table cellpadding="0" cellspacing="0" role="presentation">
          <tr>
            <td style="background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);border-radius:12px;width:44px;height:44px;text-align:center;vertical-align:middle;padding:5px;">
              <img
                src="${escapeHtml(logoSrc)}"
                alt="PayWaka"
                width="32"
                height="32"
                style="display:block;width:32px;height:32px;margin:0 auto;border:0;outline:none;text-decoration:none;"
              />
            </td>
            <td style="padding-left:11px;vertical-align:middle;text-align:left;">
              <span style="font-size:23px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">Pay</span><span style="font-size:23px;font-weight:800;letter-spacing:-0.02em;color:#1BF292;">waka</span>
              ${subtitle ? `<div style="font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#6EE7B7;margin-top:2px;">${escapeHtml(subtitle)}</div>` : ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;
}

export function getPasswordResetEmailHtml({
  displayName,
  email,
  resetUrl,
  requestTime,
  isGoogleOnly = false,
  portal = "customer",
}) {
  const safeName = escapeHtml(displayName || "there");
  const safeEmail = escapeHtml(email || "");
  const safeUrl = escapeHtml(resetUrl || "");
  const safeTime = escapeHtml(requestTime || "");
  const portalLabel = portal === "merchant" ? "PayWaka Merchant Portal" : "PayWaka App";
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset Your PayWaka Password</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("Account Recovery")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#10B981;background-image:linear-gradient(90deg,#047857 0%,#00E887 50%,#047857 100%);"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#34D399;">
                        Password Reset Request
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        Reset Your PayWaka Password
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        Hi <strong style="color:#F8FAFC;">${safeName}</strong>, we received a request to reset the password for your PayWaka account. Tap the button below to choose a new password inside PayWaka.
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;overflow:hidden;">
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Account</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;word-break:break-all;">${safeEmail}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Portal</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;">${escapeHtml(portalLabel)}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Requested At</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;">${safeTime} (WAT)</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Link Validity</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:700;color:#34D399;">60 Minutes &bull; Single-Use</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  ${isGoogleOnly
      ? `
                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(16,185,129,0.08);border-left:3px solid #10B981;border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <p style="margin:0;font-size:13px;line-height:1.55;color:#CBD5E1;">
                              <strong style="color:#34D399;">Google Sign-In Note:</strong> You previously signed in with Google. Completing this reset will let you sign in with either Google or your email and password.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  `
      : ""
    }

                  <tr>
                    <td align="center" style="padding-bottom:24px;">
                      <a
                        href="${safeUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:14px 34px;border-radius:9999px;text-decoration:none;letter-spacing:0.01em;"
                      >
                        Reset My Password &rarr;
                      </a>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:20px;">
                      <div style="background:#070D0A;border:1px solid #162A22;border-radius:12px;padding:12px 14px;">
                        <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;margin-bottom:6px;">
                          Or copy this secure link into your browser
                        </div>
                        <div style="font-family:'JetBrains Mono',monospace;font-size:11px;line-height:1.5;color:#6EE7B7;word-break:break-all;">
                          ${formatNonAutoLinkedUrl(resetUrl)}
                        </div>
                      </div>
                    </td>
                  </tr>

                  <tr>
                    <td>
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(251,191,36,0.08);border-left:3px solid #FBBF24;border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <p style="margin:0;font-size:13px;line-height:1.55;color:#CBD5E1;">
                              If you didn&apos;t request a password reset, you can safely ignore this email—your account remains secure. PayWaka will <strong style="color:#FBBF24;">never</strong> ask for your password, OTP, or 4-digit Transaction PIN.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  Sent securely by PayWaka Account Protection.<br />
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getPasswordChangedEmailHtml({
  displayName,
  email,
  eventTime,
  loginUrl,
}) {
  const safeName = escapeHtml(displayName || "there");
  const safeEmail = escapeHtml(email || "");
  const safeTime = escapeHtml(eventTime || "");
  const safeLoginUrl = escapeHtml(loginUrl || "https://paywakaapp.com/auth/login");
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your PayWaka Password Was Changed</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("Security Alert")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#10B981;background-image:linear-gradient(90deg,#047857 0%,#00E887 50%,#047857 100%);"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#34D399;">
                        Password Updated
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        Your PayWaka Password Was Reset
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:20px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        Hi <strong style="color:#F8FAFC;">${safeName}</strong>, this is a confirmation that your PayWaka account password was changed successfully.
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;overflow:hidden;">
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Account</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;word-break:break-all;">${safeEmail}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Completed At</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;">${safeTime} (WAT)</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Status</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:700;color:#34D399;">Completed &bull; 2FA &amp; PIN Preserved</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td align="center" style="padding-bottom:22px;">
                      <a
                        href="${safeLoginUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:13px 32px;border-radius:9999px;text-decoration:none;"
                      >
                        Sign In to PayWaka &rarr;
                      </a>
                    </td>
                  </tr>

                  <tr>
                    <td>
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(239,68,68,0.08);border-left:3px solid #EF4444;border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <p style="margin:0;font-size:13px;line-height:1.55;color:#FCA5A5;">
                              <strong>Didn&apos;t make this change?</strong> Secure your account immediately by resetting your password again and contacting PayWaka Support.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getEmailVerificationHtml({
  displayName,
  email,
  verificationUrl,
  requestTime,
}) {
  const safeName = escapeHtml(displayName || "there");
  const safeEmail = escapeHtml(email || "");
  const safeUrl = escapeHtml(verificationUrl || "");
  const safeTime = escapeHtml(requestTime || "");
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Verify Your PayWaka Email</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("Email Verification")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#10B981;background-image:linear-gradient(90deg,#047857 0%,#00E887 50%,#047857 100%);"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#34D399;">
                        Confirm Your Identity
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        Verify Your PayWaka Email
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        Welcome <strong style="color:#F8FAFC;">${safeName}</strong>! Please confirm your email address below first so we know this account belongs to you.
                      </p>
                      <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#94A3B8;">
                        <strong style="color:#34D399;">Next step to unlock your account number:</strong> After verifying your email, you will complete a quick identity check using your BVN inside PayWaka. Central Bank of Nigeria (CBN) rules do not allow unverified virtual accounts, so your PayWaka virtual bank account is issued as soon as your BVN check passes.
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;overflow:hidden;">
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Account Email</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;word-break:break-all;">${safeEmail}</div>
                          </td>
                        </tr>
                        ${safeTime
      ? `
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Requested At</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;">${safeTime} (WAT)</div>
                          </td>
                        </tr>`
      : ""
    }
                        <tr>
                          <td style="padding:12px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Action</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:700;color:#34D399;">One-Time Email Confirmation</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td align="center" style="padding-bottom:24px;">
                      <a
                        href="${safeUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:14px 34px;border-radius:9999px;text-decoration:none;letter-spacing:0.01em;"
                      >
                        Verify Email Address &rarr;
                      </a>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:20px;">
                      <div style="background:#070D0A;border:1px solid #162A22;border-radius:12px;padding:12px 14px;">
                        <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;margin-bottom:6px;">
                          Or paste this verification link into your browser
                        </div>
                        <div style="font-family:'JetBrains Mono',monospace;font-size:11px;line-height:1.5;color:#6EE7B7;word-break:break-all;">
                          ${formatNonAutoLinkedUrl(verificationUrl)}
                        </div>
                      </div>
                    </td>
                  </tr>

                  <tr>
                    <td>
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(251,191,36,0.08);border-left:3px solid #FBBF24;border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <p style="margin:0;font-size:13px;line-height:1.55;color:#CBD5E1;">
                              If you did not create a PayWaka account with this email, you can ignore this message. PayWaka will <strong style="color:#FBBF24;">never</strong> ask for your PIN, password, or OTP.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  Sent securely by PayWaka Account Protection.<br />
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getLoginAlertEmailHtml({
  displayName,
  email,
  loginTime,
  signInMethod,
  securityUrl = "https://paywakaapp.com/auth/forgot-password",
  settingsUrl = "https://paywakaapp.com/settings",
}) {
  const safeName = escapeHtml(displayName || "there");
  const safeEmail = escapeHtml(email || "");
  const safeTime = escapeHtml(loginTime || "");
  const safeMethod = escapeHtml(signInMethod || "Email & Password");
  const safeSecurityUrl = escapeHtml(securityUrl);
  const safeSettingsUrl = escapeHtml(settingsUrl);
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>New Sign-In Detected &ndash; PayWaka</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("Security Alert")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#10B981;background-image:linear-gradient(90deg,#047857 0%,#00E887 50%,#047857 100%);"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#34D399;">
                        New Sign-In Detected
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        Recent Sign-In Activity
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:20px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        Hi <strong style="color:#F8FAFC;">${safeName}</strong>, a new sign-in was just recorded on your PayWaka account. Here are the session details:
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;overflow:hidden;">
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Account</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;word-break:break-all;">${safeEmail}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Time</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;">${safeTime} (WAT)</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Sign-In Method</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:700;color:#34D399;">${safeMethod}</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:16px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(16,185,129,0.08);border-left:3px solid #10B981;border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <p style="margin:0;font-size:13px;line-height:1.55;color:#CBD5E1;">
                              If this was <strong style="color:#34D399;">you</strong>, no further action is needed.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:24px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(239,68,68,0.08);border-left:3px solid #EF4444;border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <p style="margin:0;font-size:13px;line-height:1.55;color:#FCA5A5;">
                              <strong>Didn&apos;t recognize this sign-in?</strong> Reset your password immediately and review your active security settings.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td align="center">
                      <a
                        href="${safeSecurityUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:13px 32px;border-radius:9999px;text-decoration:none;"
                      >
                        Secure My Account &rarr;
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  Manage login alerts in <a href="${safeSettingsUrl}" style="color:#34D399;text-decoration:underline;">PayWaka Settings</a>.<br />
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getPinSecurityEmailHtml({
  displayName,
  actionLabel,
  bodyText,
  eventTime,
  securityUrl = "https://paywakaapp.com/settings",
}) {
  const safeName = escapeHtml(displayName || "Valued Customer");
  const safeAction = escapeHtml(actionLabel || "PIN Updated");
  const safeBody = escapeHtml(bodyText || "");
  const safeTime = escapeHtml(eventTime || "");
  const safeSecurityUrl = escapeHtml(securityUrl);
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>PayWaka PIN Security Alert</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("Transaction Security")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#10B981;background-image:linear-gradient(90deg,#047857 0%,#00E887 50%,#047857 100%);"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#34D399;">
                        PIN Security Alert
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        ${safeAction}
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:20px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        Hi <strong style="color:#F8FAFC;">${safeName}</strong>, ${safeBody}
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;overflow:hidden;">
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Security Event</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;">${safeAction}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Time</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:600;color:#F8FAFC;">${safeTime} (WAT)</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Status</div>
                            <div style="margin-top:4px;font-size:14px;font-weight:700;color:#34D399;">Completed Successfully</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td align="center" style="padding-bottom:22px;">
                      <a
                        href="${safeSecurityUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:13px 32px;border-radius:9999px;text-decoration:none;"
                      >
                        Review Account Security &rarr;
                      </a>
                    </td>
                  </tr>

                  <tr>
                    <td>
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(239,68,68,0.08);border-left:3px solid #EF4444;border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <p style="margin:0;font-size:13px;line-height:1.55;color:#FCA5A5;">
                              <strong>Didn&apos;t authorize this PIN change?</strong> Open PayWaka immediately to freeze activity, reset your password, and contact PayWaka Support.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getPadiTokenResendEmailHtml({
  displayName = "PayWaka Member",
  token = "",
  meterNo = "",
  disco = "Electricity",
  amountNaira = 0,
  reference = "",
}) {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Your PayWaka Electricity Token</title></head>
  <body style="margin:0;padding:0;background:#040806;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#040806;padding:32px 16px;">
      <tr>
        <td align="center">
          <table width="100%" style="max-width:560px;background:#0B1411;border:1px solid #163026;border-radius:20px;padding:32px;">
            ${buildEmailHeader("PADI SUPPORT")}
            <tr>
              <td>
                <h1 style="margin:0 0 8px;font-size:20px;font-weight:800;color:#F8FAFC;">Electricity Token Re-sent</h1>
                <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#CBD5E1;">
                  Hi ${escapeHtml(displayName)}, Padi verified your ${escapeHtml(disco)} payment of <strong>&#8358;${Number(amountNaira || 0).toLocaleString("en-NG")}</strong>. Here is your meter token:
                </p>
                <div style="background:#051F17;border:1px solid #10B981;border-radius:14px;padding:18px;text-align:center;margin-bottom:18px;">
                  <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#6EE7B7;">METER TOKEN</div>
                  <div style="margin-top:6px;font-size:22px;font-weight:900;letter-spacing:0.14em;color:#1BF292;font-family:monospace;">${escapeHtml(token)}</div>
                </div>
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#07100D;border:1px solid #163026;border-radius:12px;padding:14px;">
                  <tr><td style="font-size:12px;color:#94A3B8;padding:4px 0;">Meter Number</td><td align="right" style="font-size:12px;font-weight:700;color:#F8FAFC;font-family:monospace;">${escapeHtml(meterNo || "N/A")}</td></tr>
                  <tr><td style="font-size:12px;color:#94A3B8;padding:4px 0;">Reference</td><td align="right" style="font-size:12px;font-weight:700;color:#F8FAFC;font-family:monospace;">${escapeHtml(reference || "N/A")}</td></tr>
                </table>
                <p style="margin:20px 0 0;font-size:12px;color:#64748B;">&copy; ${year} PayWaka. All rights reserved.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getPadiWeeklyDigestEmailHtml({
  weekKey = "",
  totalDisputes = 0,
  autoResolvedCount = 0,
  autoResolveRatePct = 0,
  medianResolutionMinutes = 0,
  topCategories = [],
  topFailingServices = [],
  voucherIssuesByMerchant = [],
  topThemes = [],
  flaggedServices = [],
  avgSatisfaction = null,
  merchantFeedbackCount = 0,
}) {
  const year = new Date().getFullYear();
  const catRows = topCategories.length
    ? topCategories.map((c) => `<tr><td style="padding:6px 0;color:#E2E8F0;font-size:13px;">${escapeHtml(c.category)}</td><td align="right" style="padding:6px 0;color:#1BF292;font-weight:700;font-size:13px;">${c.count}</td></tr>`).join("")
    : `<tr><td colspan="2" style="padding:6px 0;color:#94A3B8;font-size:13px;">No disputes recorded this week.</td></tr>`;

  const themeRows = topThemes.length
    ? topThemes.map((t) => `<tr><td style="padding:8px 0;border-bottom:1px solid #163026;"><div style="color:#F8FAFC;font-size:13px;font-weight:700;">${escapeHtml(t.themeKey)} (${t.count})</div><div style="color:#94A3B8;font-size:12px;margin-top:2px;">&ldquo;${escapeHtml(t.exampleNote || t.summary || "")}&rdquo;</div></td></tr>`).join("")
    : `<tr><td style="padding:6px 0;color:#94A3B8;font-size:13px;">No feedback themes recorded this week.</td></tr>`;

  const flagHtml = flaggedServices.length
    ? `<div style="margin-top:14px;background:rgba(248,113,113,0.1);border-left:3px solid #F87171;padding:10px 14px;border-radius:0 10px 10px 0;color:#FCA5A5;font-size:13px;"><strong>Services &gt;20% Thumbs-Down:</strong> ${flaggedServices.map((s) => `${escapeHtml(s.service)} (${s.downRatePct}%)`).join(", ")}</div>`
    : "";

  const svcRows = topFailingServices.length
    ? topFailingServices.map((s) => `${escapeHtml(s.service)} (${s.count})`).join(", ")
    : "None";

  const merchantRows = voucherIssuesByMerchant.length
    ? voucherIssuesByMerchant.map((m) => `${escapeHtml(m.merchant)} (${m.count})`).join(", ")
    : "None";

  return `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Padi Weekly Report (${escapeHtml(weekKey)})</title></head>
  <body style="margin:0;padding:0;background:#040806;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#040806;padding:32px 16px;">
      <tr>
        <td align="center">
          <table width="100%" style="max-width:600px;background:#0B1411;border:1px solid #163026;border-radius:20px;padding:32px;">
            ${buildEmailHeader(`PADI WEEKLY DIGEST · ${weekKey}`)}
            <tr>
              <td>
                <h1 style="margin:0 0 14px;font-size:20px;font-weight:800;color:#F8FAFC;">Disputes &amp; Product Feedback Summary</h1>
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin-bottom:20px;">
                  <tr>
                    <td style="width:33%;background:#07100D;border:1px solid #163026;border-radius:12px;padding:12px;">
                      <div style="font-size:10px;color:#94A3B8;text-transform:uppercase;">Total Disputes</div>
                      <div style="font-size:20px;font-weight:800;color:#F8FAFC;margin-top:4px;">${totalDisputes}</div>
                    </td>
                    <td style="width:8px;"></td>
                    <td style="width:33%;background:#07100D;border:1px solid #163026;border-radius:12px;padding:12px;">
                      <div style="font-size:10px;color:#94A3B8;text-transform:uppercase;">Auto-Resolve</div>
                      <div style="font-size:20px;font-weight:800;color:#1BF292;margin-top:4px;">${autoResolveRatePct}% (${autoResolvedCount})</div>
                    </td>
                    <td style="width:8px;"></td>
                    <td style="width:33%;background:#07100D;border:1px solid #163026;border-radius:12px;padding:12px;">
                      <div style="font-size:10px;color:#94A3B8;text-transform:uppercase;">Median Resolve</div>
                      <div style="font-size:20px;font-weight:800;color:#FBBF24;margin-top:4px;">${medianResolutionMinutes}m</div>
                    </td>
                  </tr>
                </table>
                <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#6EE7B7;margin-bottom:8px;">Top Dispute Categories</div>
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#07100D;border:1px solid #163026;border-radius:12px;padding:12px 16px;margin-bottom:16px;">
                  ${catRows}
                </table>
                <p style="margin:0 0 6px;font-size:13px;color:#CBD5E1;"><strong>Top Failing Services:</strong> ${svcRows}</p>
                <p style="margin:0 0 18px;font-size:13px;color:#CBD5E1;"><strong>Voucher Issues by Merchant:</strong> ${merchantRows}</p>

                <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#6EE7B7;margin-bottom:8px;">Top 5 Product Feedback Themes</div>
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#07100D;border:1px solid #163026;border-radius:12px;padding:12px 16px;">
                  ${themeRows}
                </table>
                ${flagHtml}
                <p style="margin:14px 0 0;font-size:13px;color:#CBD5E1;">
                  <strong>Avg Post-Dispute Satisfaction:</strong> ${avgSatisfaction !== null ? `${avgSatisfaction} / 5` : "N/A"} &nbsp;|&nbsp;
                  <strong>Merchant Feedback:</strong> ${merchantFeedbackCount}
                </p>
                <p style="margin:20px 0 0;font-size:12px;color:#64748B;">&copy; ${year} PayWaka. Automated weekly report from Padi.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getWalletActivatedEmailHtml({
  displayName = "PayWaka Member",
  email = "",
  bankName = "Wema Bank PLC",
  accountNumber = "",
  tierLabel = "Tier 1",
  walletUrl = "https://paywakaapp.com/wallet",
}) {
  const safeName = escapeHtml(displayName || "PayWaka Member");
  const safeEmail = escapeHtml(email || "");
  const safeBank = escapeHtml(bankName || "Wema Bank PLC");
  const safeAccount = escapeHtml(accountNumber || "");
  const safeTier = escapeHtml(tierLabel || "Tier 1");
  const safeWalletUrl = escapeHtml(walletUrl || "https://paywakaapp.com/wallet");
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your PayWaka account is ready</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("Wallet Activated")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#10B981;background-image:linear-gradient(90deg,#047857 0%,#00E887 50%,#047857 100%);"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#34D399;">
                        ${safeTier} Verified &bull; Wallet Ready
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        Your PayWaka account is ready
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:20px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        Hi <strong style="color:#F8FAFC;">${safeName}</strong>, your identity verification succeeded and your dedicated virtual bank account is now active. Transfer to the details below anytime to fund your wallet:
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;overflow:hidden;">
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Bank Name</div>
                            <div style="margin-top:4px;font-size:15px;font-weight:700;color:#F8FAFC;">${safeBank}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Virtual Account Number</div>
                            <div style="margin-top:4px;font-family:'JetBrains Mono',monospace;font-size:20px;font-weight:800;letter-spacing:0.08em;color:#1BF292;">${safeAccount}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Account Email</div>
                            <div style="margin-top:4px;font-size:13px;font-weight:600;color:#CBD5E1;word-break:break-all;">${safeEmail}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Tier 1 Limits</div>
                            <div style="margin-top:4px;font-size:13px;font-weight:700;color:#34D399;">&#8358;50,000 single &bull; &#8358;300,000 daily &bull; &#8358;300,000 max balance</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td align="center">
                      <a
                        href="${safeWalletUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:13px 32px;border-radius:9999px;text-decoration:none;"
                      >
                        Open PayWaka Wallet &rarr;
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  Sent securely by PayWaka.<br />
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getKycUpgradeDecisionEmailHtml({
  displayName = "PayWaka Member",
  approved = false,
  targetTierLabel = "Tier 2",
  reviewNote = "",
  limitsSummary = "",
  actionUrl = "https://paywakaapp.com/wallet",
}) {
  const safeName = escapeHtml(displayName || "PayWaka Member");
  const safeTier = escapeHtml(targetTierLabel || "Tier 2");
  const safeNote = escapeHtml(reviewNote || "");
  const safeLimits = escapeHtml(limitsSummary || "");
  const safeActionUrl = escapeHtml(actionUrl || "https://paywakaapp.com/wallet");
  const year = new Date().getFullYear();

  const badgeText = approved ? `${safeTier} Approved` : `${safeTier} Upgrade Update`;
  const headingText = approved
    ? `Your account has been upgraded to ${safeTier}`
    : `Your ${safeTier} upgrade needs attention`;
  const bodyText = approved
    ? `Hi <strong style="color:#F8FAFC;">${safeName}</strong>, our Compliance team has approved your identity upgrade. Your new transaction limits are now active:`
    : `Hi <strong style="color:#F8FAFC;">${safeName}</strong>, we could not approve your ${safeTier} upgrade request yet. Please review our Compliance team's note below and resubmit when ready:`;

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(headingText)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("KYC Upgrade Review")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:${approved ? "#10B981" : "#F59E0B"};"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:${approved ? "rgba(16,185,129,0.12)" : "rgba(245,158,11,0.12)"};border:1px solid ${approved ? "rgba(52,211,153,0.28)" : "rgba(245,158,11,0.35)"};font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:${approved ? "#34D399" : "#FBBF24"};">
                        ${badgeText}
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        ${headingText}
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:18px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        ${bodyText}
                      </p>
                    </td>
                  </tr>

                  ${safeLimits
      ? `<tr>
                    <td style="padding-bottom:16px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;">
                        <tr>
                          <td style="padding:14px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">New Account Limits</div>
                            <div style="margin-top:4px;font-size:13px;font-weight:700;color:#34D399;">${safeLimits}</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>`
      : ""
    }

                  ${safeNote
      ? `<tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:rgba(16,185,129,0.06);border-left:3px solid ${approved ? "#10B981" : "#F59E0B"};border-radius:0 10px 10px 0;">
                        <tr>
                          <td style="padding:12px 16px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#94A3B8;">Compliance Note</div>
                            <p style="margin:6px 0 0;font-size:13px;line-height:1.55;color:#E2E8F0;">${safeNote}</p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>`
      : ""
    }

                  <tr>
                    <td align="center">
                      <a
                        href="${safeActionUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:13px 32px;border-radius:9999px;text-decoration:none;"
                      >
                        ${approved ? "Open My Wallet" : "Review & Resubmit"} &rarr;
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  Sent securely by PayWaka Compliance.<br />
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getAccountClosedEmailHtml({
  displayName = "PayWaka Member",
  email = "",
  closedDateLabel = "",
  retentionUntilLabel = "",
}) {
  const safeName = escapeHtml(displayName || "PayWaka Member");
  const safeEmail = escapeHtml(email || "");
  const safeClosed = escapeHtml(closedDateLabel || "");
  const safeRetention = escapeHtml(retentionUntilLabel || "");
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your PayWaka Account Has Been Closed</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("Account Closure Confirmation")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#64748B;"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        Your PayWaka account is closed
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:18px;">
                      <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                        Hi <strong style="color:#F8FAFC;">${safeName}</strong>, your PayWaka account (${safeEmail}) has been closed as requested. Sign-in access and all transactions have been permanently disabled.
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:20px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;">
                        <tr>
                          <td style="padding:12px 18px;border-bottom:1px solid #162A22;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Closed Date</div>
                            <div style="margin-top:4px;font-size:13px;font-weight:700;color:#F8FAFC;">${safeClosed}</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 18px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#64748B;">Statutory Record Retention</div>
                            <div style="margin-top:4px;font-size:13px;font-weight:600;color:#CBD5E1;">Retained until ${safeRetention} (5 years under Nigeria AML/CFT &amp; NDPA 2023 rules)</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td>
                      <p style="margin:0;font-size:12px;line-height:1.6;color:#94A3B8;">
                        If you did not request this closure or need copies of your past statements, contact <a href="mailto:support@paywakaapp.com" style="color:#34D399;text-decoration:underline;">support@paywakaapp.com</a>.
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  Sent securely by PayWaka.<br />
                  &copy; ${year} PayWaka. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getWeeklyComplianceDigestEmailHtml({
  weekKey = "",
  totalOpenFlags = 0,
  groupedByType = [],
  pendingUpgradesCount = 0,
  dashboardUrl = "https://paywakaapp.com/admin?tab=Compliance",
}) {
  const safeWeek = escapeHtml(weekKey || "Current Week");
  const safeUrl = escapeHtml(dashboardUrl || "https://paywakaapp.com/admin?tab=Compliance");
  const year = new Date().getFullYear();

  const rowsHtml =
    Array.isArray(groupedByType) && groupedByType.length > 0
      ? groupedByType
        .map(
          (g) => `<tr>
              <td style="padding:10px 14px;border-bottom:1px solid #162A22;font-size:13px;font-weight:700;color:#F8FAFC;">${escapeHtml(g.type)}</td>
              <td style="padding:10px 14px;border-bottom:1px solid #162A22;font-size:13px;font-weight:800;color:#34D399;text-align:right;">${Number(g.count || 0)}</td>
            </tr>`,
        )
        .join("")
      : `<tr>
          <td colspan="2" style="padding:14px;font-size:13px;color:#94A3B8;text-align:center;">No open compliance flags this week.</td>
        </tr>`;

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Weekly AML/CFT Compliance Digest</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("AML/CFT Compliance Digest")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #162A22;overflow:hidden;box-shadow:0 24px 60px -20px rgba(0,0,0,0.85);">
                <div style="height:4px;background:#10B981;"></div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:12px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.28);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#34D399;">
                        Weekly Digest &bull; ${safeWeek}
                      </span>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:14px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#F8FAFC;">
                        ${Number(totalOpenFlags || 0)} Open Compliance ${Number(totalOpenFlags || 0) === 1 ? "Flag" : "Flags"}
                      </h1>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:18px;">
                      <p style="margin:0;font-size:14px;line-height:1.6;color:#CBD5E1;">
                        Weekly summary of open AML/CFT monitoring alerts and pending Tier 2/3 KYC reviews (<strong style="color:#F8FAFC;">${Number(pendingUpgradesCount || 0)} pending upgrades</strong>).
                      </p>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding-bottom:22px;">
                      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#070D0A;border:1px solid #162A22;border-radius:14px;overflow:hidden;">
                        ${rowsHtml}
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td align="center">
                      <a
                        href="${safeUrl}"
                        style="display:inline-block;background:#10B981;color:#02261E;font-size:14px;font-weight:800;padding:13px 32px;border-radius:9999px;text-decoration:none;"
                      >
                        Review in Compliance Console &rarr;
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-top:24px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                  Internal Compliance Operations Report &bull; PayWaka.<br />
                  &copy; ${year} PayWaka.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function getSanctionsAlertEmailHtml({
  uid = "",
  matchType = "exact_name_and_dob",
  listSource = "UN/NIGERIA",
  matchedEntryName = "",
  flagId = "",
  dashboardUrl = "https://paywakaapp.com/admin?tab=Compliance",
}) {
  const safeUid = escapeHtml(uid || "");
  const safeType = escapeHtml(matchType || "");
  const safeSource = escapeHtml(listSource || "");
  const safeMatched = escapeHtml(matchedEntryName || "");
  const safeFlagId = escapeHtml(flagId || "");
  const safeUrl = escapeHtml(dashboardUrl || "https://paywakaapp.com/admin?tab=Compliance");

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>P0 Sanctions Match Auto-Lock Alert</title>
  </head>
  <body style="margin:0;padding:0;background-color:#040806;font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#F8FAFC;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#040806;padding:36px 14px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
            ${buildEmailHeader("P0 Sanctions Alert")}

            <tr>
              <td style="background:#0B1411;border-radius:22px;border:1px solid #EF4444;overflow:hidden;">
                <div style="height:4px;background:#EF4444;"></div>
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="padding:32px 32px 28px;">
                  <tr>
                    <td style="padding-bottom:12px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.4);font-size:10px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#FCA5A5;">
                        P0 SANCTIONS MATCH &bull; OUTGOING AUTO-LOCKED
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding-bottom:14px;">
                      <h1 style="margin:0;font-size:20px;font-weight:800;color:#F8FAFC;">Immediate Compliance Review Required</h1>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding-bottom:18px;">
                      <p style="margin:0;font-size:14px;line-height:1.6;color:#CBD5E1;">
                        Account <strong style="color:#F8FAFC;">${safeUid}</strong> triggered a <strong style="color:#FCA5A5;">${safeType}</strong> match against <strong>${safeSource}</strong> (${safeMatched}). Outgoing transfers have been automatically locked (<code style="color:#34D399;">withdrawalsLocked = true</code>) without notifying the user.
                      </p>
                      <p style="margin:10px 0 0;font-size:12px;color:#94A3B8;">Flag ID: ${safeFlagId}</p>
                    </td>
                  </tr>
                  <tr>
                    <td align="center">
                      <a href="${safeUrl}" style="display:inline-block;background:#EF4444;color:#FFFFFF;font-size:14px;font-weight:800;padding:12px 28px;border-radius:9999px;text-decoration:none;">
                        Inspect Flag in Admin Console &rarr;
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
