/**
 * Padi Flutterwave v3 Verifier Adapter
 * Strictly uses Flutterwave v3 endpoints (never v4) and existing secret accessor.
 */

export async function verifyFlutterwaveDeposit({
  txn,
  flwSecretKey,
  fetchFn = fetch,
}) {
  if (!txn) {
    return { status: "unknown", providerRef: null, amount: 0, currency: "NGN", raw: null };
  }

  const flwId = txn.flwTransferId || txn.flwId || null;
  const txRef = String(txn.flw_ref || txn.tx_ref || txn.reference || "").trim();
  if (!flwId && !txRef) {
    return { status: "not_found", providerRef: null, amount: 0, currency: "NGN", raw: null };
  }

  const url = flwId
    ? `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(flwId)}/verify`
    : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`;

  try {
    const res = await fetchFn(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${flwSecretKey}`,
        Accept: "application/json",
      },
    });
    const json = await res.json().catch(() => null);

    if (!res.ok || json?.status !== "success" || !json?.data) {
      const msg = String(json?.message || "").toLowerCase();
      return {
        status: res.status === 404 || msg.includes("no transaction") ? "not_found" : "unknown",
        providerRef: txRef || String(flwId || ""),
        amount: 0,
        currency: "NGN",
        raw: { status: json?.status || "error", message: json?.message || `HTTP ${res.status}` },
      };
    }

    const d = json.data;
    const rawStatus = String(d.status || "").toUpperCase();
    const mappedStatus =
      rawStatus === "SUCCESSFUL"
        ? "success"
        : rawStatus === "FAILED" || rawStatus === "CANCELLED"
          ? "failed"
          : rawStatus === "PENDING" || rawStatus === "NEW"
            ? "pending"
            : "unknown";

    return {
      status: mappedStatus,
      providerRef: String(d.flw_ref || d.tx_ref || d.id || txRef || ""),
      amount: Number(d.amount || 0),
      currency: String(d.currency || "NGN").toUpperCase(),
      raw: {
        id: d.id || null,
        status: rawStatus,
        amount: Number(d.amount || 0),
        currency: d.currency || "NGN",
        flw_ref: d.flw_ref || null,
      },
    };
  } catch (err) {
    return {
      status: "unknown",
      providerRef: txRef || String(flwId || ""),
      amount: 0,
      currency: "NGN",
      raw: { error: err?.message || "Network error" },
    };
  }
}

export async function verifyFlutterwaveWithdrawal({
  txn,
  flwSecretKey,
  fetchFn = fetch,
}) {
  if (!txn) {
    return { status: "unknown", providerRef: null, sessionId: null, raw: null };
  }

  const reference = String(txn.tx_ref || txn.reference || "").trim();
  if (!reference) {
    return { status: "unknown", providerRef: null, sessionId: null, raw: null };
  }

  try {
    const url = `https://api.flutterwave.com/v3/transfers?reference=${encodeURIComponent(reference)}`;
    const res = await fetchFn(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${flwSecretKey}`,
        Accept: "application/json",
      },
    });
    const json = await res.json().catch(() => null);
    let flwTransfer = null;
    if (json?.status === "success" && Array.isArray(json.data) && json.data.length > 0) {
      flwTransfer = json.data[0];
    } else if (json?.status === "success" && json.data && !Array.isArray(json.data)) {
      flwTransfer = json.data;
    }

    if (!flwTransfer) {
      return {
        status: "unknown",
        providerRef: reference,
        sessionId: null,
        raw: { message: json?.message || "No transfer record returned" },
      };
    }

    const rawStatus = String(flwTransfer.status || "").toUpperCase();
    const mappedStatus =
      rawStatus === "SUCCESSFUL"
        ? "success"
        : rawStatus === "FAILED" || rawStatus === "CANCELLED"
          ? "failed"
          : rawStatus === "NEW" || rawStatus === "PENDING"
            ? "pending"
            : "unknown";

    return {
      status: mappedStatus,
      providerRef: String(flwTransfer.reference || flwTransfer.id || reference),
      sessionId: String(flwTransfer.complete_message || flwTransfer.id || ""),
      raw: {
        id: flwTransfer.id || null,
        status: rawStatus,
        reference: flwTransfer.reference || reference,
        amount: Number(flwTransfer.amount || 0),
        complete_message: flwTransfer.complete_message || "",
      },
    };
  } catch (err) {
    return {
      status: "unknown",
      providerRef: reference,
      sessionId: null,
      raw: { error: err?.message || "Network error" },
    };
  }
}
