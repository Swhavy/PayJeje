/**
 * Padi ClubKonnect Verifier Adapter
 * Wraps PayWaka's existing verifyClubKonnectOrderStatus (APIQueryV1) and returns
 * a normalized verifier result with zero secret leakage.
 */

export async function verifyClubKonnectDispute({
  txn,
  verifyClubKonnectOrderStatus,
}) {
  if (!txn) {
    return { status: "unknown", providerRef: null, token: null, raw: null };
  }

  const requestId = String(txn.tx_ref || txn.reference || txn.id || "").trim();
  const orderId = String(txn.orderId || txn.response?.orderid || "").trim() || null;
  if (!requestId && !orderId) {
    return { status: "unknown", providerRef: null, token: null, raw: null };
  }

  const res = await verifyClubKonnectOrderStatus(requestId, orderId, {
    category: txn.category || "",
    meterType: txn.meterType === "Postpaid" ? "02" : "01",
  });

  if (!res || !res.checked) {
    return {
      status: "unknown",
      providerRef: orderId || requestId,
      token: txn.tokenPin || txn.token || null,
      raw: null,
    };
  }

  const ckData = res.data || {};
  const rawToken =
    ckData?.metertoken ||
    ckData?.MeterToken ||
    ckData?.token ||
    ckData?.pin ||
    txn.tokenPin ||
    txn.token ||
    "";
  const token = rawToken && rawToken !== "000123" ? String(rawToken).trim() : null;
  const providerRef = String(ckData?.orderid || orderId || requestId || "").trim() || null;

  if (res.isSuccess) {
    return {
      status: "success",
      providerRef,
      token,
      units: ckData?.units || ckData?.Units || txn.units || "",
      raw: {
        status: ckData?.status || ckData?.orderstatus || "ORDER_COMPLETED",
        statusCode: String(ckData?.statuscode ?? ckData?.statusCode ?? "200"),
        orderId: providerRef,
      },
    };
  }

  if (res.isPending) {
    return {
      status: "pending",
      providerRef,
      token: null,
      raw: {
        status: ckData?.status || ckData?.orderstatus || "ORDER_RECEIVED",
        statusCode: String(ckData?.statuscode ?? ckData?.statusCode ?? "100"),
        orderId: providerRef,
      },
    };
  }

  if (res.isFailed || res.needsCancel) {
    return {
      status: "failed",
      providerRef,
      token: null,
      reason: res.reason || ckData?.remark || ckData?.description || "Provider failed",
      raw: {
        status: ckData?.status || ckData?.orderstatus || "FAILED",
        statusCode: String(ckData?.statuscode ?? ckData?.statusCode ?? ""),
        orderId: providerRef,
      },
    };
  }

  return {
    status: "unknown",
    providerRef,
    token,
    raw: {
      status: ckData?.status || "UNKNOWN",
      statusCode: String(ckData?.statuscode ?? ckData?.statusCode ?? ""),
    },
  };
}
