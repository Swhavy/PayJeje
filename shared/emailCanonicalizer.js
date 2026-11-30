/**
 * PayWaka Anti-Duplicate & Email Canonicalization Policy
 *
 * Enforces strict single-account-per-identity rules across client signup/auth UI:
 *  - Explicitly rejects '+' sub-addressing (e.g. user+1@gmail.com, user+promo@domain.com)
 *  - Rejects quoted local-parts, invisible/homoglyph chars, and unsafe routing chars
 *  - Blocks disposable, temporary, and relay-alias email domains (including subdomains)
 *  - Canonicalizes dot-blind (Gmail/Googlemail) and provider domain aliases
 *    (googlemail -> gmail, me/mac -> icloud, pm.me/protonmail.* -> proton.me)
 */

const INVISIBLE_OR_CONTROL_RE = /[\u0000-\u001F\u007F\u200B-\u200D\u2060\uFEFF\u00AD]/;
const SAFE_LOCAL_PART_RE = /^[a-z0-9._-]+$/;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export const DOMAIN_ALIAS_MAP = Object.freeze({
  "googlemail.com": "gmail.com",
  "me.com": "icloud.com",
  "mac.com": "icloud.com",
  "pm.me": "proton.me",
  "protonmail.com": "proton.me",
  "protonmail.ch": "proton.me",
});

export const DOT_BLIND_DOMAINS = new Set(["gmail.com"]);

export const DISPOSABLE_AND_RELAY_DOMAINS = new Set([
  "mailinator.com",
  "mailinator.net",
  "mailinator.org",
  "mailinator2.com",
  "guerrillamail.com",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamail.biz",
  "guerrillamailblock.com",
  "sharklasers.com",
  "grr.la",
  "pokemail.net",
  "spam4.me",
  "tempmail.com",
  "tempmail.net",
  "tempmail.org",
  "temp-mail.org",
  "temp-mail.io",
  "temp-mail.de",
  "tempmailo.com",
  "tempail.com",
  "tempinbox.com",
  "tmpmail.org",
  "tmpmail.net",
  "10minutemail.com",
  "10minutemail.net",
  "10minutemail.org",
  "10minutemail.co.uk",
  "10minemail.com",
  "20minutemail.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "cool.fr.nf",
  "jetable.fr.nf",
  "courriel.fr.nf",
  "moncourrier.fr.nf",
  "speed.1s.fr",
  "trashmail.com",
  "trashmail.me",
  "trashmail.net",
  "trashmail.org",
  "trashmail.de",
  "getnada.com",
  "nada.email",
  "nada.ltd",
  "maildrop.cc",
  "dispostable.com",
  "fakeinbox.com",
  "mohmal.com",
  "emailondeck.com",
  "throwawaymail.com",
  "throwaway.email",
  "mintemail.com",
  "harakirimail.com",
  "mailnesia.com",
  "burnermail.io",
  "burner.kiwi",
  "mailcatch.com",
  "mailnull.com",
  "mytemp.email",
  "discard.email",
  "discardmail.com",
  "spamgourmet.com",
  "mailexpire.com",
  "incognitomail.org",
  "inboxkitten.com",
  "moakt.com",
  "moakt.cc",
  "moakt.ws",
  "tmail.ws",
  "emailfake.com",
  "generator.email",
  "crazymailing.com",
  "getairmail.com",
  "mailforspam.com",
  "mailtemp.info",
  "tempemail.co",
  "tempemail.net",
  "fakemail.net",
  "fakemailgenerator.com",
  "dropmail.me",
  "emkei.cz",
  "byom.de",
  "wegwerfmail.de",
  "wegwerfmail.net",
  "trash-mail.com",
  "spambog.com",
  "spambox.us",
  "spamcero.com",
  "spamex.com",
  "spamfree24.org",
  "binkmail.com",
  "bobmail.info",
  "chammy.info",
  "devnullmail.com",
  "dodgeit.com",
  "dodgit.com",
  "e4ward.com",
  "filzmail.com",
  "gishpuppy.com",
  "haltospam.com",
  "jetable.org",
  "kasmail.com",
  "kurzepost.de",
  "lookugly.com",
  "meltmail.com",
  "mierdamail.com",
  "nomail.xl.cx",
  "nospamfor.us",
  "nowmymail.com",
  "objectmail.com",
  "obobbo.com",
  "oneoffemail.com",
  "owlpic.com",
  "pookmail.com",
  "proxymail.eu",
  "rcpt.at",
  "rmqkr.net",
  "rppkn.com",
  "safe-mail.net",
  "saynotospams.com",
  "selfdestructingmail.com",
  "sendspamhere.com",
  "shiftmail.com",
  "skeefmail.com",
  "slopsbox.com",
  "smellfear.com",
  "snakemail.com",
  "sneakemail.com",
  "soodonims.com",
  "spambob.com",
  "spamcon.org",
  "spamday.com",
  "spamgob.com",
  "spaml.com",
  "spammotel.com",
  "spamspot.com",
  "superrito.com",
  "teleworm.us",
  "thankyou2010.com",
  "thisisnotmyrealemail.com",
  "tradermail.info",
  "tyldd.com",
  "uggsrock.com",
  "upliftnow.com",
  "venompen.com",
  "veryrealemail.com",
  "webm4il.info",
  "wh4f.org",
  "whyspam.me",
  "willselfdestruct.com",
  "xagloo.com",
  "xemaps.com",
  "xents.com",
  "xmaily.com",
  "xoxy.net",
  "zehnminuten.de",
  "zippymail.info",
  "zoemail.org",
  // Privacy / unlimited alias relay services used to create multi-account clones
  "simplelogin.com",
  "simplelogin.io",
  "slmail.me",
  "aleeas.com",
  "anonaddy.me",
  "addy.io",
  "duck.com",
  "mozmail.com",
  "relay.firefox.com",
  "passmail.net",
  "passinbox.com",
  "passfwd.com",
]);

function normalizeAsciiDomain(rawDomain) {
  const cleaned = String(rawDomain || "").trim().toLowerCase();
  if (!cleaned) return "";
  try {
    const parsed = new URL(`http://${cleaned}`);
    return parsed.hostname.toLowerCase();
  } catch {
    return cleaned;
  }
}

function matchesBlockedDomain(domain) {
  if (!domain) return false;
  if (DISPOSABLE_AND_RELAY_DOMAINS.has(domain)) return true;
  const parts = domain.split(".");
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join(".");
    if (DISPOSABLE_AND_RELAY_DOMAINS.has(parent)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates and canonicalizes an email address.
 *
 * @param {string} rawEmail
 * @param {{ allowPlusInCanonicalLookup?: boolean }} [options]
 */
export function validateAndCanonicalizeEmail(rawEmail, options = {}) {
  const { allowPlusInCanonicalLookup = false } = options;
  const trimmed = String(rawEmail || "").trim();

  if (!trimmed) {
    return {
      valid: false,
      code: "EMAIL_REQUIRED",
      message: "Email address is required.",
    };
  }

  if (INVISIBLE_OR_CONTROL_RE.test(trimmed) || /\s/.test(trimmed)) {
    return {
      valid: false,
      code: "INVALID_EMAIL_CHARS",
      message: "Email contains invalid or hidden whitespace characters.",
    };
  }

  // Normalize fullwidth @/dot or URL-encoded plus attempts before parsing
  if (/%2b/i.test(trimmed) || trimmed.includes('"') || trimmed.includes("'")) {
    return {
      valid: false,
      code: "PLUS_ALIAS_FORBIDDEN",
      message: "Email aliases, quotes, or encoded '+' tricks are not allowed on PayWaka.",
    };
  }

  const parts = trimmed.toLowerCase().split("@");
  if (parts.length !== 2) {
    return {
      valid: false,
      code: "INVALID_EMAIL_FORMAT",
      message: "Please enter a valid email address.",
    };
  }

  const [rawLocal, rawDomain] = parts;
  const domain = normalizeAsciiDomain(rawDomain);

  if (!rawLocal || rawLocal.length > 64 || !domain || domain.length > 253) {
    return {
      valid: false,
      code: "INVALID_EMAIL_FORMAT",
      message: "Please enter a valid email address.",
    };
  }

  const domainLabels = domain.split(".");
  if (
    domainLabels.length < 2 ||
    domainLabels[domainLabels.length - 1].length < 2 ||
    !domainLabels.every((label) => DOMAIN_LABEL_RE.test(label))
  ) {
    return {
      valid: false,
      code: "INVALID_EMAIL_DOMAIN",
      message: "Please enter a valid email domain (e.g. name@gmail.com).",
    };
  }

  if (rawLocal.startsWith(".") || rawLocal.endsWith(".") || rawLocal.includes("..")) {
    return {
      valid: false,
      code: "INVALID_EMAIL_FORMAT",
      message: "Email username cannot start/end with a dot or contain consecutive dots.",
    };
  }

  if (rawLocal.includes("+")) {
    if (!allowPlusInCanonicalLookup) {
      return {
        valid: false,
        code: "PLUS_ALIAS_FORBIDDEN",
        message:
          "Email aliases using '+' (e.g. name+1@gmail.com) are not allowed on PayWaka. Please use your primary email address.",
      };
    }
  } else if (!SAFE_LOCAL_PART_RE.test(rawLocal)) {
    return {
      valid: false,
      code: "INVALID_EMAIL_FORMAT",
      message:
        "Email username contains unsupported special characters. Use only letters, numbers, dots, underscores, or hyphens.",
    };
  }

  if (matchesBlockedDomain(domain)) {
    return {
      valid: false,
      code: "DISPOSABLE_EMAIL_FORBIDDEN",
      message:
        "Disposable, temporary, or alias-relay email addresses are not permitted on PayWaka.",
    };
  }

  const canonicalDomain = DOMAIN_ALIAS_MAP[domain] || domain;
  if (matchesBlockedDomain(canonicalDomain)) {
    return {
      valid: false,
      code: "DISPOSABLE_EMAIL_FORBIDDEN",
      message:
        "Disposable, temporary, or alias-relay email addresses are not permitted on PayWaka.",
    };
  }

  // Strip any +tag suffix when constructing canonical identity
  let canonicalLocal = rawLocal.split("+")[0];

  // Validate cleaned local part in lookup mode as well
  if (!canonicalLocal || !SAFE_LOCAL_PART_RE.test(canonicalLocal)) {
    return {
      valid: false,
      code: "INVALID_EMAIL_FORMAT",
      message: "Please enter a valid primary email address.",
    };
  }

  // Gmail / Googlemail ignore dots in the local-part completely
  if (DOT_BLIND_DOMAINS.has(canonicalDomain)) {
    canonicalLocal = canonicalLocal.replace(/\./g, "");
  }

  const normalizedEmail = `${rawLocal}@${domain}`;
  const canonicalEmail = `${canonicalLocal}@${canonicalDomain}`;

  return {
    valid: true,
    normalizedEmail,
    canonicalEmail,
    domain,
    canonicalDomain,
  };
}
