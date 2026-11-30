import { DOUBLE_CHARGE_WINDOW_MS } from "../config.js";
import { verifyClubKonnectDispute } from "./clubkonnect.js";

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "string" || typeof ts === "number") {
    const ms = Date.parse(String(ts));
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

function getRecipientIdentifier(txn = {}) {
  return String(
    txn.customerId ||
      txn.phone ||
      txn.meterNo ||
      txn.smartCardNo ||
      txn.recipientAccountNumber ||
      txn.account_number ||
      "",
  ).trim();
}

/**
 * Verifies potential double charges in users/{uid}/Transactions within a 10-minute window
 * for the same service category, recipient, and amount.
 */
export async function verifyDoubleCharge({
  db,
  uid,
  txn,
  verifyClubKonnectOrderStatus,
}) {
  if (!db || !uid || !txn) {
    return { status: "unknown", duplicateDebits: [], raw: null };
  }

  const targetAmt = Number(txn.amount || 0);
  const targetCat = String(txn.category || "");
  const targetRecipient = getRecipientIdentifier(txn);
  const targetMs = toMillis(txn.createdAt || txn.created_at) || Date.now();

  const txSnap = await db
    .collection("users")
    .doc(uid)
    .collection("Transactions")
    .where("category", "==", targetCat)
    .where("amount", "==", targetAmt)
    .limit(20)
    .get();

  const matches = [];
  for (const docSnap of txSnap.docs) {
    const d = { id: docSnap.id, ...docSnap.data() };
    const ms = toMillis(d.createdAt || d.created_at);
    const sameRecipient =
      !targetRecipient || getRecipientIdentifier(d) === targetRecipient;
    if (sameRecipient && (!ms || Math.abs(ms - targetMs) <= DOUBLE_CHARGE_WINDOW_MS)) {
      let providerStatus = String(d.status || "").toLowerCase();
      if (
        typeof verifyClubKonnectOrderStatus === "function" &&
        ["airtime", "data", "electricity", "cable"].includes(targetCat.toLowerCase())
      ) {
        const ckRes = await verifyClubKonnectDispute({
          txn: d,
          verifyClubKonnectOrderStatus,
        }).catch(() => null);
        if (ckRes?.status && ckRes.status !== "unknown") {
          providerStatus = ckRes.status;
        }
      }
      matches.push({ txn: d, providerStatus });
    }
  }

  return {
    status: matches.length >= 2 ? "duplicate_found" : "single_debit",
    duplicateDebits: matches,
    raw: { matchCount: matches.length, targetAmt, targetCat, targetRecipient },
  };
}

/**
 * Checks whether a withdrawal has already been reversed/refunded in Firestore.
 */
export async function verifyWithdrawalReversal({ db, uid, txn }) {
  if (!txn) return { reversalExists: false };
  if (txn.refunded === true || String(txn.status || "").toUpperCase() === "REFUNDED") {
    return { reversalExists: true };
  }
  const ref = String(txn.tx_ref || txn.reference || "").trim();
  if (!db || !uid || !ref) return { reversalExists: false };

  const owedSnap = await db.collection("owed_refunds").doc(ref).get().catch(() => null);
  return {
    reversalExists: Boolean(owedSnap?.exists && owedSnap.data()?.status === "SETTLED"),
  };
}

/**
 * Inspects PayWaka's live Phase 3/4/5 meal voucher collections:
 * `meal_vouchers`, `meal_redemptions`, and `meal_vendors`.
 */
export async function verifyMealVoucher({ db, uid, voucherId, nowMs = Date.now() }) {
  if (!db || !voucherId) {
    return { status: "unknown", voucherStatus: "missing", raw: null };
  }

  const voucherSnap = await db.collection("meal_vouchers").doc(voucherId).get();
  if (!voucherSnap.exists) {
    return { status: "not_found", voucherStatus: "missing", raw: null };
  }

  const vData = { id: voucherSnap.id, ...voucherSnap.data() };
  if (vData.userId && uid && vData.userId !== uid) {
    return { status: "unauthorized", voucherStatus: "forbidden", raw: null };
  }

  const redSnap = await db
    .collection("meal_redemptions")
    .where("voucherId", "==", voucherSnap.id)
    .get();
  const redemptions = redSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const successfulRedemptions = redemptions.filter(
    (r) => String(r.status || "").toLowerCase() === "completed",
  );

  let vendor = null;
  if (vData.vendorId) {
    const vSnap = await db.collection("meal_vendors").doc(String(vData.vendorId)).get();
    if (vSnap.exists) {
      const vd = vSnap.data() || {};
      vendor = {
        id: vSnap.id,
        name: vd.name || vData.vendorName || "Partner Vendor",
        contactPhone: vd.contactPhone || vd.phone || "",
        contactEmail: vd.contactEmail || vd.email || "",
        isActive: vd.isActive !== false,
      };
    }
  }

  const expiresMs = toMillis(vData.expiresAt);
  const expired = Boolean(expiresMs && expiresMs < nowMs) || vData.status === "expired";
  const rawStatus = String(vData.status || "").toLowerCase();
  const isMarkedUsed = rawStatus === "redeemed" || rawStatus === "used";

  let voucherStatus = "active";
  if (successfulRedemptions.length >= 2) {
    voucherStatus = "double_redeemed";
  } else if (isMarkedUsed && successfulRedemptions.length === 0) {
    voucherStatus = "used_without_redemption";
  } else if (isMarkedUsed && successfulRedemptions.length === 1) {
    voucherStatus = "redeemed";
  } else if (!isMarkedUsed && successfulRedemptions.length > 0) {
    voucherStatus = "conflicting_records";
  } else if (expired) {
    voucherStatus = "expired";
  }

  return {
    status: "verified",
    voucherStatus,
    expired,
    redemptionCount: successfulRedemptions.length,
    vendorActive: vendor ? vendor.isActive : true,
    conflictingRecords: voucherStatus === "conflicting_records",
    voucher: {
      id: vData.id,
      voucherCode: vData.voucherCode || vData.id,
      title: vData.offerTitle || vData.title || "Meal Voucher",
      discountNaira: Number(vData.discountNaira || 0),
      vendorId: vData.vendorId || null,
      vendorName: vendor?.name || vData.vendorName || "Partner Vendor",
      expiresAtIso: expiresMs ? new Date(expiresMs).toISOString() : null,
      status: vData.status,
    },
    vendor,
    redemptions: successfulRedemptions.map((r) => ({
      id: r.id,
      redemptionReference: r.redemptionReference || r.id,
      vendorBranch: r.vendorBranch || "",
      billAmountNaira: Number(r.billAmountNaira || 0),
      discountNaira: Number(r.discountNaira || 0),
      finalPayableNaira: Number(r.finalPayableNaira || 0),
      redeemedAtMs: toMillis(r.redeemedAt || r.createdAt),
    })),
    raw: {
      voucherStatus,
      redemptionCount: successfulRedemptions.length,
      expired,
      vendorName: vendor?.name || vData.vendorName || null,
    },
  };
}
