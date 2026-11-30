import crypto from "crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DEFAULT_PERIOD_SECONDS = 30;
const DEFAULT_DIGITS = 6;

/**
 * Encode raw bytes to an uppercase RFC 4648 Base32 string (without padding).
 */
export function encodeBase32(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decode a Base32 secret (tolerant of spaces, hyphens, lowercase, and padding).
 */
export function decodeBase32(base32Input) {
  const cleaned = String(base32Input || "")
    .toUpperCase()
    .replace(/[\s=-]+/g, "");

  if (!cleaned) {
    throw new Error("Invalid Base32 TOTP secret: empty input.");
  }

  let bits = 0;
  let value = 0;
  const bytes = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character at index ${i}.`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generate a cryptographically random 160-bit (20-byte) Base32 TOTP secret.
 */
export function generateTotpSecret(byteLength = 20) {
  return encodeBase32(crypto.randomBytes(byteLength));
}

/**
 * Build standard otpauth:// URI recognized by Google Authenticator, Authy, 1Password, and Apple Passwords.
 */
export function buildOtpAuthUri({
  secret,
  accountLabel,
  issuer = "PayWaka",
  digits = DEFAULT_DIGITS,
  period = DEFAULT_PERIOD_SECONDS,
}) {
  const safeIssuer = String(issuer || "PayWaka").trim() || "PayWaka";
  const safeLabel = String(accountLabel || "PayWaka User").trim() || "PayWaka User";
  const label = `${encodeURIComponent(safeIssuer)}:${encodeURIComponent(safeLabel)}`;
  const params = new URLSearchParams({
    secret: String(secret || "").replace(/\s+/g, "").toUpperCase(),
    issuer: safeIssuer,
    algorithm: "SHA1",
    digits: String(digits),
    period: String(period),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * Compute RFC 6238 TOTP token for a given counter step or timestamp.
 */
export function generateTotpCode(
  secretBase32,
  timestampMs = Date.now(),
  period = DEFAULT_PERIOD_SECONDS,
  digits = DEFAULT_DIGITS,
) {
  const key = decodeBase32(secretBase32);
  const step = Math.floor(Number(timestampMs) / 1000 / period);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step), 0);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaryCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = 10 ** digits;
  return String(binaryCode % mod).padStart(digits, "0");
}

/**
 * Verify a 6-digit TOTP code with ±window step tolerance, constant-time compare,
 * and replay protection via `lastUsedStep`.
 */
export function verifyTotpCode({
  secretBase32,
  token,
  timestampMs = Date.now(),
  window = 1,
  period = DEFAULT_PERIOD_SECONDS,
  digits = DEFAULT_DIGITS,
  lastUsedStep = null,
}) {
  const cleaned = String(token || "").replace(/\D/g, "");
  if (cleaned.length !== digits) {
    return { valid: false, matchedStep: null, replayed: false };
  }

  const currentStep = Math.floor(Number(timestampMs) / 1000 / period);
  const tokenBuf = Buffer.from(cleaned, "utf8");

  for (let delta = -window; delta <= window; delta += 1) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = generateTotpCode(secretBase32, step * period * 1000, period, digits);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (
      tokenBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(tokenBuf, expectedBuf)
    ) {
      if (typeof lastUsedStep === "number" && step <= lastUsedStep) {
        return { valid: false, matchedStep: step, replayed: true };
      }
      return { valid: true, matchedStep: step, replayed: false };
    }
  }

  return { valid: false, matchedStep: null, replayed: false };
}

function deriveAesKey(rawKey) {
  const keyInput = String(rawKey || "");
  if (!keyInput) {
    throw new Error("Missing encryption key material for TOTP secrets.");
  }
  return crypto.createHash("sha256").update(keyInput, "utf8").digest();
}

/**
 * Encrypt sensitive TOTP secret at rest using AES-256-GCM.
 */
export function encryptSecret(plaintext, rawKey) {
  const key = deriveAesKey(rawKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext || ""), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypt AES-256-GCM TOTP secret payload.
 */
export function decryptSecret(payload, rawKey) {
  const parts = String(payload || "").split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted TOTP secret payload.");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveAesKey(rawKey);
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(dataB64, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

function hashRecoveryCode(normalizedCode, pepper) {
  return crypto
    .createHmac("sha256", String(pepper || "paywaka-totp-recovery"))
    .update(normalizedCode)
    .digest("hex");
}

/**
 * Generate 8 single-use recovery codes (XXXX-XXXX) and their salted hashes.
 */
export function generateRecoveryCodes(count = 8, pepper = "paywaka-totp-recovery") {
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // unambiguous characters
  const plainCodes = [];
  const hashedCodes = [];

  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8);
    let raw = "";
    for (let j = 0; j < 8; j += 1) {
      raw += charset[bytes[j] % charset.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plainCodes.push(formatted);
    hashedCodes.push({
      hash: hashRecoveryCode(raw, pepper),
      used: false,
    });
  }

  return { plainCodes, hashedCodes };
}

/**
 * Validate and consume a one-time recovery code (constant-time comparison).
 */
export function consumeRecoveryCode(inputCode, hashedCodes = [], pepper = "paywaka-totp-recovery") {
  const normalized = String(inputCode || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  if (normalized.length !== 8 || !Array.isArray(hashedCodes)) {
    return { valid: false, updatedCodes: hashedCodes || [] };
  }

  const candidateBuf = Buffer.from(hashRecoveryCode(normalized, pepper), "hex");
  let matchedIndex = -1;

  hashedCodes.forEach((entry, index) => {
    if (!entry || entry.used || !entry.hash) return;
    const storedBuf = Buffer.from(String(entry.hash), "hex");
    if (
      storedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(storedBuf, candidateBuf)
    ) {
      matchedIndex = index;
    }
  });

  if (matchedIndex === -1) {
    return { valid: false, updatedCodes: hashedCodes };
  }

  const updatedCodes = hashedCodes.map((entry, idx) =>
    idx === matchedIndex
      ? { ...entry, used: true, usedAt: new Date().toISOString() }
      : entry,
  );

  return { valid: true, updatedCodes };
}
