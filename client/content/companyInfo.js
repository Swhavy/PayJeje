/**
 * Authoritative corporate & contact constants for PayWaka.
 * REGISTERED_RC_NUMBER and REGISTERED_ADDRESS remain empty while CAC registration is in progress;
 * callers omit empty values cleanly so no placeholder brackets render in production UI.
 */
export const REGISTERED_COMPANY_NAME =
  "PayWaka Technologies Ltd (registration in progress)";
export const REGISTERED_RC_NUMBER = "";
export const REGISTERED_ADDRESS = "";
export const PAYWAKA_SUPPORT_EMAIL = "support@paywakaapp.com";
export const PAYWAKA_WEBSITE_DOMAIN = "paywakaapp.com";

export function formatCompanyLegalLine() {
  const name = String(REGISTERED_COMPANY_NAME || "").trim();
  const rc = String(REGISTERED_RC_NUMBER || "").trim();
  const address = String(REGISTERED_ADDRESS || "").trim();
  const base = rc ? `${name} (${rc})` : name;
  return address ? `${base}, ${address}` : base;
}
