import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { functions } from "@/firebaseConfig";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatNaira } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";

const verifyPublicReceiptFn = httpsCallable(functions, "verifyPublicReceipt");

function formatVerifiedTimestamp(iso) {
  if (!iso) return "Unavailable";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unavailable";
  try {
    return new Intl.DateTimeFormat("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export default function VerifyReceipt() {
  const { ref: urlRef } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const uidHint = searchParams.get("u") || "";
  const [queryInput, setQueryInput] = useState(urlRef ? decodeURIComponent(urlRef) : "");
  const [loading, setLoading] = useState(Boolean(urlRef));
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const runVerification = useCallback(async (refValue, hintValue = "") => {
    const clean = String(refValue || "").trim();
    if (!clean) {
      setResult(null);
      setErrorMsg("Enter a PayWaka transaction reference (e.g. pwk...) to verify.");
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await verifyPublicReceiptFn({
        reference: clean,
        uidHint: hintValue || undefined,
      });
      setResult(res?.data || null);
    } catch (err) {
      console.error("[VerifyReceipt] Verification lookup failed:", err);
      setResult(null);
      setErrorMsg("Unable to verify this reference right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (urlRef) {
      const decoded = decodeURIComponent(urlRef);
      setQueryInput(decoded);
      runVerification(decoded, uidHint);
    } else {
      setResult(null);
      setErrorMsg(null);
      setLoading(false);
    }
  }, [urlRef, uidHint, runVerification]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = String(queryInput || "").trim();
    if (!trimmed) {
      setErrorMsg("Enter a PayWaka transaction reference to verify.");
      return;
    }
    if (urlRef && decodeURIComponent(urlRef) === trimmed) {
      runVerification(trimmed, uidHint);
    } else {
      navigate(`/verify/${encodeURIComponent(trimmed)}`);
    }
  };

  const receipt = result?.receipt || null;
  const isSettled = Boolean(result?.found && receipt?.isSettled);
  const isFoundNotSettled = Boolean(result?.found && !receipt?.isSettled);
  const isNotFound = Boolean(result && !result.found);

  return (
    <div className="min-h-screen bg-[#040806] text-white flex flex-col">
      <Navbar />

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 pt-28 pb-16 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-xs font-semibold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Official PayWaka Receipt Verification</span>
          </div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-white">
            Verify a PayWaka transaction
          </h1>
          <p className="text-sm text-slate-400 max-w-lg mx-auto">
            Confirm whether a payment actually settled on PayWaka&apos;s live ledger instead of trusting a screenshot alone.
          </p>
        </div>

        {/* Manual Reference Lookup Form */}
        <form
          onSubmit={handleSubmit}
          className="pw-glass-hero p-4 sm:p-5 flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Enter reference (e.g. pwk1733...)"
              aria-label="Transaction reference"
              className="pl-10 h-11 bg-[#07110C] border-white/15 text-white placeholder:text-slate-500 font-mono text-sm"
            />
          </div>
          <Button
            type="submit"
            disabled={loading}
            className="h-11 px-6 bg-[#10B981] hover:bg-[#34D399] text-[#02261E] font-bold shrink-0"
          >
            {loading ? "Checking..." : "Verify"}
          </Button>
        </form>

        {errorMsg && (
          <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 flex items-start gap-3 text-sm text-amber-200">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-8 text-center space-y-2">
            <div className="w-8 h-8 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin mx-auto" />
            <p className="text-sm font-medium text-slate-300">
              Checking PayWaka&apos;s live ledger...
            </p>
          </div>
        )}

        {/* Not Found / Anti-Fraud Alert */}
        {!loading && isNotFound && (
          <div className="rounded-3xl border border-rose-500/40 bg-rose-500/10 p-6 sm:p-7 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-rose-500/20 border border-rose-400/35 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-6 h-6 text-rose-400" />
              </div>
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-300 block">
                  Unverified Reference
                </span>
                <h2 className="font-display font-bold text-lg sm:text-xl text-white">
                  No PayWaka record found
                </h2>
                <p className="text-sm text-rose-100/90 leading-relaxed">
                  {result?.message ||
                    "No PayWaka transaction matches this reference. Do not release goods or funds based on an unverified screenshot."}
                </p>
              </div>
            </div>

            {result?.reference && (
              <div className="rounded-xl bg-black/30 border border-white/10 px-4 py-2.5 text-xs flex items-center justify-between gap-2">
                <span className="text-slate-400">Checked reference</span>
                <span className="font-mono text-white break-all">{result.reference}</span>
              </div>
            )}
          </div>
        )}

        {/* Found Receipt Proof (Settled OR Not Settled Warning) */}
        {!loading && receipt && (
          <div
            className={cn(
              "rounded-3xl border p-6 sm:p-7 space-y-5 backdrop-blur-2xl",
              isSettled
                ? "border-emerald-400/35 bg-[#07150E]/90 shadow-[0_24px_60px_-20px_rgba(16,185,129,0.25)]"
                : "border-amber-400/40 bg-amber-950/25",
            )}
          >
            {/* Status Banner */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={cn(
                    "w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0",
                    isSettled
                      ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-400"
                      : receipt.status === "FAILED"
                        ? "bg-rose-500/20 border-rose-400/40 text-rose-400"
                        : "bg-amber-500/20 border-amber-400/40 text-amber-400",
                  )}
                >
                  {isSettled ? (
                    <CheckCircle2 className="w-6 h-6" />
                  ) : receipt.status === "FAILED" ? (
                    <XCircle className="w-6 h-6" />
                  ) : (
                    <Clock className="w-6 h-6" />
                  )}
                </div>
                <div>
                  <h2 className="font-display font-bold text-lg sm:text-xl text-white">
                    {isSettled
                      ? "Verified Settled Payment"
                      : `Found — ${receipt.statusLabel}`}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                    {isSettled
                      ? "Confirmed directly against PayWaka's live ledger."
                      : `Live status is ${receipt.status}. Do not accept a screenshot claiming this settled.`}
                  </p>
                </div>
              </div>

              <span
                className={cn(
                  "px-2.5 py-1 rounded-full border text-[11px] font-bold uppercase tracking-wider shrink-0",
                  isSettled
                    ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-300"
                    : receipt.status === "FAILED"
                      ? "bg-rose-500/20 border-rose-400/40 text-rose-300"
                      : "bg-amber-500/20 border-amber-400/40 text-amber-300",
                )}
              >
                {receipt.status}
              </span>
            </div>

            {isFoundNotSettled && (
              <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  This transaction has <strong>not completed as successful</strong>. Wait until live verification shows <strong>SUCCESSFUL</strong> before releasing value.
                </span>
              </div>
            )}

            {/* Amount Hero */}
            <div className="rounded-2xl bg-black/30 border border-white/10 p-4 text-center space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                Transaction Amount ({receipt.currency})
              </span>
              <p className="font-display font-extrabold text-3xl sm:text-4xl text-white tabular-nums">
                {formatNaira(receipt.amount)}
              </p>
            </div>

            {/* Official Proof Fields */}
            <dl className="divide-y divide-white/[0.07] text-sm">
              <div className="py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-400">Type</dt>
                <dd className="font-semibold text-white text-right">
                  {receipt.category}
                </dd>
              </div>

              {receipt.bankOrProvider && (
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-400">Bank / Provider</dt>
                  <dd className="font-semibold text-white text-right">
                    {receipt.bankOrProvider}
                  </dd>
                </div>
              )}

              {receipt.recipientName && (
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-400">Recipient</dt>
                  <dd className="font-semibold text-white text-right">
                    {receipt.recipientName}
                  </dd>
                </div>
              )}

              {receipt.recipientAccountMasked && (
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-400">Destination</dt>
                  <dd className="font-mono font-semibold text-white text-right">
                    {receipt.recipientAccountMasked}
                  </dd>
                </div>
              )}

              <div className="py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-400">Date &amp; Time</dt>
                <dd className="font-medium text-slate-200 text-right">
                  {formatVerifiedTimestamp(receipt.timestampIso)}
                </dd>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-400 shrink-0">Reference</dt>
                <dd className="font-mono text-xs sm:text-sm text-emerald-300 text-right break-all">
                  {receipt.reference}
                </dd>
              </div>

              {receipt.sessionId && (
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-400 shrink-0">Session ID</dt>
                  <dd className="font-mono text-xs text-slate-200 text-right break-all">
                    {receipt.sessionId}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
