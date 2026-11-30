const TOTP_SESSION_KEY = "paywaka_totp_verified_session_v1";

function readStore(storage) {
  try {
    const raw = storage.getItem(TOTP_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function markTotpVerified(uid, authTime = null, rememberMe = true) {
  if (typeof window === "undefined" || !uid) return;
  const record = {
    uid: String(uid),
    authTime: authTime !== null && authTime !== undefined ? Number(authTime) : null,
    verifiedAt: Date.now(),
  };
  const serialized = JSON.stringify(record);
  try {
    window.sessionStorage.setItem(TOTP_SESSION_KEY, serialized);
  } catch {
    // Ignore storage quota issues
  }
  try {
    if (rememberMe) {
      window.localStorage.setItem(TOTP_SESSION_KEY, serialized);
    } else {
      window.localStorage.removeItem(TOTP_SESSION_KEY);
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function isTotpVerifiedForSession(uid, authTime = null) {
  if (typeof window === "undefined" || !uid) return false;
  const sessionRec = readStore(window.sessionStorage);
  const localRec = readStore(window.localStorage);
  const record = sessionRec || localRec;
  if (!record || record.uid !== String(uid)) return false;

  if (
    authTime !== null &&
    authTime !== undefined &&
    record.authTime !== null &&
    record.authTime !== undefined &&
    Number(authTime) > Number(record.authTime)
  ) {
    return false;
  }

  return true;
}

export function clearTotpSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TOTP_SESSION_KEY);
    window.localStorage.removeItem(TOTP_SESSION_KEY);
  } catch {
    // Ignore storage access errors
  }
}
