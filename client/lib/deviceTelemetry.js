const DEVICE_INSTALL_STORAGE_KEY = "paywaka_device_install_id";

export function getOrCreateDeviceInstallId() {
  try {
    const existing = localStorage.getItem(DEVICE_INSTALL_STORAGE_KEY);
    if (existing && existing.length >= 8) {
      return existing;
    }
    const created =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `pwkdev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_INSTALL_STORAGE_KEY, created);
    return created;
  } catch {
    return "";
  }
}

export async function reportAuthDeviceSession(
  recordAuthDeviceSessionFn,
  { isInitialSignup = false } = {},
) {
  if (typeof recordAuthDeviceSessionFn !== "function") return null;
  const installId = getOrCreateDeviceInstallId();
  if (!installId) return null;

  try {
    const userAgent = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
    return await recordAuthDeviceSessionFn({
      installId,
      userAgent,
      isInitialSignup: Boolean(isInitialSignup),
    });
  } catch {
    // Telemetry is strictly non-blocking so login/signup never fails on telemetry issues
    return null;
  }
}
