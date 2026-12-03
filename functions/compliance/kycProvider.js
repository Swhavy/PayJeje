/**
 * Pluggable KYC Verification Provider Adapter.
 *
 * Per launch architecture, implements ONLY the Flutterwave v3 BVN Consent
 * adapter (`POST /v3/bvn/verifications` + `GET /v3/bvn/verifications/:reference`).
 * Additional providers (e.g., for Tier 2/3 automated ID or liveness) can be
 * registered behind this interface later without changing `kycService.js`.
 */

const FLW_BVN_BASE_URL = "https://api.flutterwave.com/v3/bvn/verifications";
const REQUEST_TIMEOUT_MS = 12000;

function extractBvnConsentFields(rawData = {}, fallbackRef = "") {
  const bvnObj = rawData?.bvn_data || rawData?.bvnData || rawData || {};
  const bvnDigits = String(
    rawData?.bvn || bvnObj?.bvn || "",
  ).replace(/\D/g, "");

  return {
    status: String(rawData?.status || bvnObj?.status || "").trim(),
    reference: String(rawData?.reference || fallbackRef || "").trim(),
    firstName: String(
      bvnObj?.first_name || bvnObj?.firstName || rawData?.first_name || rawData?.firstName || "",
    ).trim(),
    middleName: String(
      bvnObj?.middle_name || bvnObj?.middleName || rawData?.middle_name || "",
    ).trim(),
    lastName: String(
      bvnObj?.last_name || bvnObj?.lastName || rawData?.last_name || rawData?.lastName || "",
    ).trim(),
    dateOfBirth: String(
      bvnObj?.date_of_birth ||
        bvnObj?.dateOfBirth ||
        rawData?.date_of_birth ||
        rawData?.dateOfBirth ||
        "",
    ).trim(),
    phoneNumber: String(
      bvnObj?.phone_number ||
        bvnObj?.phoneNumber1 ||
        bvnObj?.phone_number1 ||
        rawData?.phone_number ||
        "",
    ).trim(),
    bvnLast4: bvnDigits.length >= 4 ? `***${bvnDigits.slice(-4)}` : null,
  };
}

export function createKycProvider({
  getFlwSecretKey,
  fetchFn = globalThis.fetch,
  logger = console,
} = {}) {
  const providerId = "flutterwave_bvn_consent";

  async function initiateBvnConsent({ bvn, firstName, lastName, redirectUrl }, options = {}) {
    const cleanBvn = String(bvn || "").replace(/\D/g, "");
    const cleanFirst = String(firstName || "").trim();
    const cleanLast = String(lastName || "").trim();
    const cleanRedirect = String(redirectUrl || "").trim();
    const activeFetch = options.fetchFn || fetchFn;

    const secretKey = typeof getFlwSecretKey === "function" ? getFlwSecretKey() : "";
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";

    if (isEmulator && process.env.KYC_EMULATOR_MOCK === "true" && !options.fetchFn) {
      const mockRef = `FLW_BVN_MOCK_${Date.now()}`;
      return {
        provider: providerId,
        reference: mockRef,
        redirectUrl: `${cleanRedirect}?reference=${encodeURIComponent(mockRef)}&mock=1`,
      };
    }

    if (!secretKey) {
      throw new Error("Flutterwave API key is not configured for BVN verification.");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await activeFetch(FLW_BVN_BASE_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          bvn: cleanBvn,
          firstname: cleanFirst,
          lastname: cleanLast,
          redirect_url: cleanRedirect,
        }),
        signal: controller.signal,
      });

      const body = await res.json().catch(() => null);
      if (!res.ok || body?.status !== "success") {
        const msg = String(body?.message || `Flutterwave BVN initiation returned HTTP ${res.status}`);
        logger?.warn?.(`[KYCProvider] BVN consent initiation failed (HTTP ${res.status}): ${msg}`);
        const err = new Error(msg);
        err.httpStatus = res.status;
        throw err;
      }

      const data = body.data || {};
      const reference = String(data.reference || "").trim();
      const consentUrl = String(data.url || data.redirect_url || "").trim();
      if (!reference || !consentUrl) {
        throw new Error("Flutterwave BVN initiation response omitted reference or consent URL.");
      }

      return {
        provider: providerId,
        reference,
        redirectUrl: consentUrl,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyBvnConsent({ reference }, options = {}) {
    const cleanRef = String(reference || "").trim();
    if (!cleanRef) {
      throw new Error("BVN consent reference is required.");
    }

    const activeFetch = options.fetchFn || fetchFn;
    const secretKey = typeof getFlwSecretKey === "function" ? getFlwSecretKey() : "";
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";

    if (isEmulator && process.env.KYC_EMULATOR_MOCK === "true" && !options.fetchFn && cleanRef.startsWith("FLW_BVN_MOCK_")) {
      return {
        provider: providerId,
        status: "COMPLETED",
        reference: cleanRef,
        firstName: options.mockFirstName || "Emulator",
        middleName: "",
        lastName: options.mockLastName || "User",
        dateOfBirth: options.mockDob || "1998-05-14",
        phoneNumber: "08012345678",
        bvnLast4: "***7890",
      };
    }

    if (!secretKey) {
      throw new Error("Flutterwave API key is not configured for BVN verification.");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await activeFetch(
        `${FLW_BVN_BASE_URL}/${encodeURIComponent(cleanRef)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: "application/json",
          },
          signal: controller.signal,
        },
      );

      const body = await res.json().catch(() => null);
      if (!res.ok || body?.status !== "success") {
        const msg = String(body?.message || `Flutterwave BVN check returned HTTP ${res.status}`);
        logger?.warn?.(`[KYCProvider] BVN consent status check failed (HTTP ${res.status}) for ref=${cleanRef}`);
        const err = new Error(msg);
        err.httpStatus = res.status;
        throw err;
      }

      const extracted = extractBvnConsentFields(body.data || {}, cleanRef);
      return {
        provider: providerId,
        ...extracted,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyNin() {
    return {
      mode: "manual_review",
      verified: false,
      provider: "manual_admin_review",
    };
  }

  async function verifyGovernmentId() {
    return {
      mode: "manual_review",
      verified: false,
      provider: "manual_admin_review",
    };
  }

  async function verifyLiveness() {
    return {
      mode: "manual_review",
      verified: false,
      provider: "manual_admin_review",
    };
  }

  return {
    providerId,
    initiateBvnConsent,
    verifyBvnConsent,
    verifyNin,
    verifyGovernmentId,
    verifyLiveness,
  };
}
