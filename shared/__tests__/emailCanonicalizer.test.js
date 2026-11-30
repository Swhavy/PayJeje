import { describe, expect, it } from "vitest";
import { validateAndCanonicalizeEmail } from "../emailCanonicalizer";

describe("validateAndCanonicalizeEmail", () => {
  it("explicitly rejects '+' plus-number and plus-tag sub-addressing", () => {
    const plusNum = validateAndCanonicalizeEmail("user+1@gmail.com");
    expect(plusNum.valid).toBe(false);
    expect(plusNum.code).toBe("PLUS_ALIAS_FORBIDDEN");

    const plusPromo = validateAndCanonicalizeEmail("john+promo99@outlook.com");
    expect(plusPromo.valid).toBe(false);
    expect(plusPromo.code).toBe("PLUS_ALIAS_FORBIDDEN");

    const plusYahoo = validateAndCanonicalizeEmail("a+99@yahoo.com");
    expect(plusYahoo.valid).toBe(false);
    expect(plusYahoo.code).toBe("PLUS_ALIAS_FORBIDDEN");

    const encodedPlus = validateAndCanonicalizeEmail("user%2B1@gmail.com");
    expect(encodedPlus.valid).toBe(false);
    expect(encodedPlus.code).toBe("PLUS_ALIAS_FORBIDDEN");
  });

  it("canonicalizes Gmail dot-blindness variants to identical canonicalEmail", () => {
    const plain = validateAndCanonicalizeEmail("DivineUser@gmail.com");
    const dotted = validateAndCanonicalizeEmail("d.i.v.i.n.e.user@gmail.com");
    const legacyLookupPlus = validateAndCanonicalizeEmail("di.vi.ne.user+42@gmail.com", {
      allowPlusInCanonicalLookup: true,
    });

    expect(plain.valid).toBe(true);
    expect(dotted.valid).toBe(true);
    expect(legacyLookupPlus.valid).toBe(true);

    expect(plain.canonicalEmail).toBe("divineuser@gmail.com");
    expect(dotted.canonicalEmail).toBe("divineuser@gmail.com");
    expect(legacyLookupPlus.canonicalEmail).toBe("divineuser@gmail.com");
  });

  it("unifies provider domain aliases (googlemail, me/mac, pm.me/protonmail)", () => {
    const gMail = validateAndCanonicalizeEmail("a.b.c@googlemail.com");
    expect(gMail.valid).toBe(true);
    expect(gMail.canonicalEmail).toBe("abc@gmail.com");

    const meCom = validateAndCanonicalizeEmail("Alex@me.com");
    const macCom = validateAndCanonicalizeEmail("Alex@mac.com");
    const icloudCom = validateAndCanonicalizeEmail("Alex@icloud.com");
    expect(meCom.canonicalEmail).toBe("alex@icloud.com");
    expect(macCom.canonicalEmail).toBe("alex@icloud.com");
    expect(icloudCom.canonicalEmail).toBe("alex@icloud.com");

    const pmMe = validateAndCanonicalizeEmail("Nora@pm.me");
    const protonCom = validateAndCanonicalizeEmail("Nora@protonmail.com");
    const protonCh = validateAndCanonicalizeEmail("Nora@protonmail.ch");
    expect(pmMe.canonicalEmail).toBe("nora@proton.me");
    expect(protonCom.canonicalEmail).toBe("nora@proton.me");
    expect(protonCh.canonicalEmail).toBe("nora@proton.me");
  });

  it("blocks disposable and alias-relay email domains including subdomains", () => {
    for (const bad of [
      "test@mailinator.com",
      "abc@yopmail.com",
      "x@10minutemail.com",
      "alias@sub.mailinator.com",
      "burner@simplelogin.io",
      "relay@duck.com",
    ]) {
      const res = validateAndCanonicalizeEmail(bad);
      expect(res.valid).toBe(false);
      expect(res.code).toBe("DISPOSABLE_EMAIL_FORBIDDEN");
    }
  });

  it("rejects invisible zero-width characters, spaces, and quotes", () => {
    const zw = validateAndCanonicalizeEmail("user\u200B@gmail.com");
    expect(zw.valid).toBe(false);

    const quoted = validateAndCanonicalizeEmail('"user+1"@gmail.com');
    expect(quoted.valid).toBe(false);
  });
});
