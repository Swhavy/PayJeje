/**
 * Public Receipt Verification Core (Server-Side, Strict Allowlist).
 * Allows anyone scanning a PayWaka receipt QR code or looking up a transaction
 * reference to verify authenticity directly against PayWaka's Firestore ledger
 * without relaxing Firestore security rules or exposing sensitive PII/tokens.
 */

export function sanitizePublicReference(raw) {
  const cleaned = String(raw || "").trim();
  if (cleaned.length < 4 || cleaned.length > 128) return null;
  if (!/^[A-Za-z0-9._:-]+$/.test(cleaned)) return null;
  return cleaned;
}

export function sanitizeUidHint(raw) {
  const cleaned = String(raw || "").trim();
  if (!cleaned || cleaned.toLowerCase() === "verify") return null;
  if (cleaned.length < 6 || cleaned.length > 128) return null;
  if (!/^[A-Za-z0-9._:-]+$/.test(cleaned)) return null;
  return cleaned;
}

export function sanitizeEntityName(name) {
  if (!name) return "";
  return String(name)
    .replace(/^PAYOUTSUB\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function maskPublicIdentifier(raw) {
  const clean = String(raw || "").replace(/\s+/g, "").trim();
  if (!clean) return null;
  if (clean.length <= 4) return "••••";
  return `•••• ${clean.slice(-4)}`;
}

export function normalizePublicStatus(rawStatus, data = {}) {
  const statusLower = String(rawStatus || "").trim().toLowerCase();
  const narrationLower = String(data?.narration || "").toLowerCase();

  if (
    data?.refunded === true ||
    statusLower.includes("refund") ||
    narrationLower.includes("refunded")
  ) {
    return { code: "REFUNDED", label: "Refunded", isSettled: false };
  }

  if (
    statusLower === "successful" ||
    statusLower === "success" ||
    statusLower === "completed" ||
    statusLower === "paid" ||
    statusLower === "delivered"
  ) {
    return { code: "SUCCESSFUL", label: "Successful", isSettled: true };
  }

  if (
    statusLower === "pending" ||
    statusLower === "processing" ||
    statusLower === "initiated" ||
    statusLower === "queued"
  ) {
    return { code: "PENDING", label: "Pending", isSettled: false };
  }

  if (
    statusLower === "failed" ||
    statusLower === "fail" ||
    statusLower === "error" ||
    statusLower === "reversed" ||
    statusLower === "cancelled" ||
    statusLower === "canceled"
  ) {
    return { code: "FAILED", label: "Failed", isSettled: false };
  }

  return { code: "UNKNOWN", label: "Unconfirmed", isSettled: false };
}

export function resolvePublicCategory(data = {}) {
  if (data.isProcessorFeeSlip || String(data.category || "").toLowerCase() === "fee") {
    return "Processor Fee";
  }

  const cat = String(data.category || data.billType || "").toLowerCase();
  const nar = String(data.narration || "").toLowerCase();
  const refLower = String(data.tx_ref || data.reference || data.requestId || "").toLowerCase();
  const bankLower = String(data.bankName || data.recipientBankName || "").toLowerCase();

  if (
    cat.includes("electric") ||
    cat === "utilitybills" ||
    data.meterNo ||
    data.meterNumber ||
    data.tokenPin ||
    data.token
  ) {
    return "Electricity";
  }
  if (cat.includes("data") || cat === "mobiledata" || data.planName || data.planCode) {
    return "Mobile Data";
  }
  if (cat.includes("airtime")) {
    return "Airtime";
  }
  if (cat.includes("cable") || data.smartCardNo || data.smartcardNumber || data.cableTV) {
    return "Cable TV";
  }
  if (
    data.isP2P === true ||
    refLower.startsWith("pwkp2p") ||
    refLower.startsWith("pwk-p2p") ||
    bankLower.includes("paywaka") ||
    (data.senderBarterId && data.recipientBarterId)
  ) {
    return "PayWaka P2P";
  }

  const typeLower = String(data.type || "").toLowerCase();
  const titleLower = String(data.title || "").toLowerCase();
  if (
    typeLower === "inflow" ||
    typeLower === "credit" ||
    typeLower === "income" ||
    cat === "wallet funding" ||
    cat === "deposit" ||
    cat === "cashback" ||
    cat === "earning" ||
    cat === "referral" ||
    nar === "credit" ||
    titleLower.startsWith("transfer from ")
  ) {
    return "Wallet Funding";
  }

  if (cat.includes("meal")) {
    return "Meal Voucher";
  }
  if (nar.includes("bill")) {
    return "Bill Payment";
  }
  return "Bank Withdrawal";
}

export function resolveTimestampIso(data = {}) {
  const candidates = [data.createdAt, data.timestamp, data.created_at, data.date];
  for (const val of candidates) {
    if (!val) continue;
    if (typeof val.toDate === "function") {
      const d = val.toDate();
      if (d instanceof Date && Number.isFinite(d.getTime())) return d.toISOString();
    }
    if (typeof val === "object" && Number.isFinite(Number(val._seconds ?? val.seconds))) {
      const secs = Number(val._seconds ?? val.seconds);
      const d = new Date(secs * 1000);
      if (Number.isFinite(d.getTime())) return d.toISOString();
    }
    if (val instanceof Date && Number.isFinite(val.getTime())) {
      return val.toISOString();
    }
    const parsed = new Date(val);
    if (Number.isFinite(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return null;
}

/**
 * Builds strictly allowlisted public proof-of-payment payload (Option 1):
 * includes Recipient Name + Masked Account/Phone/Meter, never leaking PII, tokens, or balances.
 */
export function buildPublicReceiptPayload(docId, data = {}) {
  const reference = String(
    data.tx_ref || data.reference || data.requestId || docId || "",
  ).trim();
  const statusInfo = normalizePublicStatus(data.status, data);
  const category = resolvePublicCategory(data);
  const isP2P = category === "PayWaka P2P" || Boolean(data.isP2P);

  const rawProvider =
    data.bankName ||
    data.recipientBankName ||
    data.network ||
    data.provider ||
    data.biller ||
    data.disco ||
    data.cableTV ||
    (isP2P ? "PayWaka Wallet" : "");
  const bankOrProvider = sanitizeEntityName(rawProvider) || null;

  const rawRecipientName =
    data.recipientName ||
    data.accountName ||
    data.customerName ||
    data.beneficiaryName ||
    data.recipientFullName ||
    "";
  const recipientName = sanitizeEntityName(rawRecipientName) || null;

  const rawIdentifier =
    data.accountNumber ||
    data.recipientAccountNumber ||
    data.account_number ||
    data.phone ||
    data.phoneNumber ||
    data.meterNo ||
    data.meterNumber ||
    data.smartCardNo ||
    data.smartcardNumber ||
    data.recipientBarterId ||
    "";
  const recipientAccountMasked = maskPublicIdentifier(rawIdentifier);

  const rawSessionId =
    data.sessionId || data.session_id || data.nibssSessionId || "";
  const sessionId = String(rawSessionId).trim() || null;

  return {
    reference,
    status: statusInfo.code,
    statusLabel: statusInfo.label,
    isSettled: statusInfo.isSettled,
    amount: Math.abs(Number(data.amount) || 0),
    currency: String(data.currency || "NGN").trim().toUpperCase() || "NGN",
    category,
    bankOrProvider,
    recipientName,
    recipientAccountMasked,
    sessionId,
    timestampIso: resolveTimestampIso(data),
    isP2P,
  };
}

async function queryFirstMatchingDoc(colRef, refValue) {
  const fields = ["tx_ref", "reference", "requestId"];
  for (const field of fields) {
    const snap = await colRef.where(field, "==", refValue).limit(1).get();
    if (snap && !snap.empty && snap.docs?.[0]?.exists) {
      return snap.docs[0];
    }
  }
  return null;
}

export async function verifyPublicReceiptCore({ db, reference, uidHint } = {}) {
  const cleanRef = sanitizePublicReference(reference);
  if (!cleanRef) {
    return {
      verified: false,
      found: false,
      reference: null,
      reason: "invalid_reference",
      message: "Enter a valid PayWaka transaction reference to verify.",
      receipt: null,
    };
  }

  if (!db) {
    throw new Error("Firestore instance is required for receipt verification.");
  }

  const cleanUid = sanitizeUidHint(uidHint);
  let matchedSnap = null;

  const capSnap = await db.collection("Transactions").doc(cleanRef).get();
  if (capSnap?.exists) {
    matchedSnap = capSnap;
  }

  if (!matchedSnap) {
    const lowSnap = await db.collection("transactions").doc(cleanRef).get();
    if (lowSnap?.exists) {
      matchedSnap = lowSnap;
    }
  }

  if (!matchedSnap && cleanUid) {
    const userTxCol = db.collection("users").doc(cleanUid).collection("Transactions");
    const userDocSnap = await userTxCol.doc(cleanRef).get();
    if (userDocSnap?.exists) {
      matchedSnap = userDocSnap;
    }
  }

  if (!matchedSnap) {
    matchedSnap = await queryFirstMatchingDoc(db.collection("Transactions"), cleanRef);
  }

  if (!matchedSnap) {
    matchedSnap = await queryFirstMatchingDoc(db.collection("transactions"), cleanRef);
  }

  if (!matchedSnap && cleanUid) {
    const userTxCol = db.collection("users").doc(cleanUid).collection("Transactions");
    matchedSnap = await queryFirstMatchingDoc(userTxCol, cleanRef);
  }

  if (!matchedSnap || !matchedSnap.exists) {
    return {
      verified: false,
      found: false,
      reference: cleanRef,
      reason: "not_found",
      message:
        "No PayWaka transaction matches this reference. Do not release goods or funds based on an unverified screenshot.",
      receipt: null,
    };
  }

  const receipt = buildPublicReceiptPayload(matchedSnap.id, matchedSnap.data() || {});
  return {
    verified: true,
    found: true,
    reference: receipt.reference,
    reason: receipt.isSettled ? "settled" : "found_not_settled",
    message: receipt.isSettled
      ? "Transaction verified against PayWaka's live ledger."
      : `Transaction record found with status ${receipt.status}. It has not completed as successful.`,
    receipt,
  };
}
