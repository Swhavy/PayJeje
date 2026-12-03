import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { ref, uploadBytes } from "firebase/storage";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileCheck2,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/components/AuthProvider";
import useCloudfunc from "@/components/useCloudfunc";
import { storage } from "@/firebaseConfig";
import { getKycTierLabel, normalizeKycTier } from "@shared/kycTiers";
import {
  useWalletFeatureFlag,
  WALLET_COMING_SOON_SUBTITLE,
  WALLET_COMING_SOON_TITLE,
} from "@/components/hooks/useWalletFeatureFlag";
import { toast } from "sonner";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ALLOWED_DOC_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const ALLOWED_LIVENESS_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

const GOV_ID_OPTIONS = [
  { value: "NIN_SLIP", label: "National ID / NIN Slip" },
  { value: "DRIVERS_LICENSE", label: "Nigerian Driver's License" },
  { value: "INTERNATIONAL_PASSPORT", label: "International Passport" },
  { value: "VOTERS_CARD", label: "Permanent Voter's Card (PVC)" },
];

function sanitizeExtension(fileName = "", fallback = "bin") {
  const parts = String(fileName || "").split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  return ext || fallback;
}

export default function UpgradeKyc() {
  const navigate = useNavigate();
  const { user: authUser } = useAuth();
  const profile = useSelector((state) => state?.user?.user) || {};
  const { submitKycUpgradeRequest, getMyKycUpgradeStatus } = useCloudfunc();
  const { walletEnabled } = useWalletFeatureFlag();

  const currentTier = normalizeKycTier(profile?.kycTier);
  const uid = authUser?.uid || profile?.uid || "";

  const [targetTier, setTargetTier] = useState(currentTier >= 2 ? 3 : 2);
  const [nin, setNin] = useState("");
  const [govIdType, setGovIdType] = useState("NIN_SLIP");
  const [residentialAddress, setResidentialAddress] = useState("");
  const [govIdFile, setGovIdFile] = useState(null);
  const [proofOfAddressFile, setProofOfAddressFile] = useState(null);
  const [utilityBillFile, setUtilityBillFile] = useState(null);
  const [selfieLivenessFile, setSelfieLivenessFile] = useState(null);

  const [loadingStatus, setLoadingStatus] = useState(true);
  const [latestRequest, setLatestRequest] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setTargetTier((prev) => (currentTier >= 2 ? 3 : prev < 2 ? 2 : prev));
  }, [currentTier]);

  const loadStatus = async () => {
    if (!uid) {
      setLoadingStatus(false);
      return;
    }
    setLoadingStatus(true);
    try {
      const res = await getMyKycUpgradeStatus();
      setLatestRequest(res?.latestRequest || null);
    } catch {
      setLatestRequest(null);
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, [uid]);

  const validateSelectedFile = (file, allowedSet, label) => {
    if (!file) return `${label} is required.`;
    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      return `${label} must be under 15MB.`;
    }
    if (!allowedSet.has(file.type)) {
      return `${label} format is not supported.`;
    }
    return null;
  };

  const uploadKycFile = async (requestId, docKey, file) => {
    const ext = sanitizeExtension(file.name, "jpg");
    const objectPath = `kyc_documents/${uid}/${requestId}/${docKey}_${Date.now()}.${ext}`;
    const storageRef = ref(storage, objectPath);
    await uploadBytes(storageRef, file, {
      contentType: file.type,
      customMetadata: { uid, requestId, docKey },
    });
    return objectPath;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (!uid) {
      setErrorMsg("Please sign in again before submitting documents.");
      return;
    }
    if (currentTier < 1) {
      setErrorMsg("Complete Tier 1 BVN verification first before upgrading to Tier 2 or Tier 3.");
      return;
    }

    const cleanNin = nin.replace(/\D/g, "");
    if (!/^\d{11}$/.test(cleanNin)) {
      setErrorMsg("Please enter a valid 11-digit NIN.");
      return;
    }
    if (residentialAddress.trim().length < 8) {
      setErrorMsg("Please enter your complete residential address.");
      return;
    }

    const govErr = validateSelectedFile(govIdFile, ALLOWED_DOC_MIMES, "Government ID");
    if (govErr) return setErrorMsg(govErr);

    const addrErr = validateSelectedFile(proofOfAddressFile, ALLOWED_DOC_MIMES, "Proof of address");
    if (addrErr) return setErrorMsg(addrErr);

    if (Number(targetTier) === 3) {
      const utilErr = validateSelectedFile(utilityBillFile, ALLOWED_DOC_MIMES, "Utility bill");
      if (utilErr) return setErrorMsg(utilErr);
      const selfieErr = validateSelectedFile(
        selfieLivenessFile,
        ALLOWED_LIVENESS_MIMES,
        "Selfie photo/video holding ID",
      );
      if (selfieErr) return setErrorMsg(selfieErr);
    }

    const requestId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
        : `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    setSubmitting(true);
    try {
      const [govIdPath, proofOfAddressPath] = await Promise.all([
        uploadKycFile(requestId, "gov_id", govIdFile),
        uploadKycFile(requestId, "proof_of_address", proofOfAddressFile),
      ]);

      let utilityBillPath = "";
      let selfieLivenessPath = "";
      if (Number(targetTier) === 3) {
        [utilityBillPath, selfieLivenessPath] = await Promise.all([
          uploadKycFile(requestId, "utility_bill", utilityBillFile),
          uploadKycFile(requestId, "selfie_liveness", selfieLivenessFile),
        ]);
      }

      await submitKycUpgradeRequest({
        requestId,
        targetTier: Number(targetTier),
        nin: cleanNin,
        govIdType,
        residentialAddress: residentialAddress.trim(),
        govIdPath,
        proofOfAddressPath,
        utilityBillPath,
        selfieLivenessPath,
      });

      toast.success(`Tier ${targetTier} upgrade request submitted for Compliance review!`);
      setNin("");
      await loadStatus();
    } catch (err) {
      const msg = String(err?.message || "").replace(/^FirebaseError:\s*/i, "");
      setErrorMsg(msg || "Could not submit upgrade request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const isPendingReview = latestRequest?.status === "pending_review";

  return (
    <DashboardLayout>
      <div className="max-w-xl mx-auto py-4 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="pw-page-title text-foreground">Upgrade Account Limits</h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Current level:{" "}
              <span className="font-bold text-brand-400">{getKycTierLabel(currentTier)}</span>
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => navigate("/wallet")}>
            <ArrowLeft className="h-4 w-4" />
            <span>Wallet</span>
          </Button>
        </div>

        {!walletEnabled ? (
          <div className="pw-glass-hero p-6 space-y-4 border-brand-400/30">
            <div className="flex items-start gap-3">
              <Clock className="h-6 w-6 text-brand-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-foreground">
                  {WALLET_COMING_SOON_TITLE}
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {WALLET_COMING_SOON_SUBTITLE}
                </p>
              </div>
            </div>
            <Button onClick={() => navigate("/dashboard")} className="w-full">
              Back to Dashboard
            </Button>
          </div>
        ) : loadingStatus ? (
          <div className="pw-glass-hero p-8 text-center space-y-3">
            <Loader2 className="h-7 w-7 animate-spin text-brand-400 mx-auto" />
            <p className="text-xs text-muted-foreground">Loading KYC upgrade status...</p>
          </div>
        ) : currentTier < 1 ? (
          <div className="pw-glass-hero p-6 space-y-4 border-amber-500/35">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-6 w-6 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-foreground">
                  Complete Tier 1 BVN Verification First
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  You must complete Tier 1 BVN verification before applying for Tier 2 (₦200,000 single / ₦500,000 daily) or Tier 3 (₦5,000,000+ daily) limits.
                </p>
              </div>
            </div>
            <Button onClick={() => navigate("/auth/verify-kyc")} className="w-full">
              Go to Tier 1 BVN Verification
            </Button>
          </div>
        ) : currentTier >= 3 ? (
          <div className="pw-glass-hero p-6 space-y-3">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 text-brand-400 shrink-0" />
              <div>
                <h2 className="text-base font-extrabold text-foreground">
                  Maximum KYC Tier Active (Tier 3)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Your account enjoys Tier 3 limits (₦5,000,000+ daily limit, no hard wallet balance cap).
                </p>
              </div>
            </div>
          </div>
        ) : (
          <>
            {latestRequest && (
              <div
                className={`pw-panel p-4 space-y-1.5 border ${
                  latestRequest.status === "pending_review"
                    ? "border-amber-500/35 bg-amber-500/10"
                    : latestRequest.status === "rejected"
                      ? "border-rose-500/35 bg-rose-500/10"
                      : "border-brand-400/30 bg-brand-tint"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    {latestRequest.status === "pending_review" ? (
                      <Clock className="h-3.5 w-3.5 text-amber-400" />
                    ) : latestRequest.status === "rejected" ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                    ) : (
                      <FileCheck2 className="h-3.5 w-3.5 text-brand-400" />
                    )}
                    Tier {latestRequest.targetTier} Request ·{" "}
                    {latestRequest.status.replace(/_/g, " ").toUpperCase()}
                  </span>
                </div>
                {latestRequest.reviewNote && (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Compliance note: <strong className="text-foreground">{latestRequest.reviewNote}</strong>
                  </p>
                )}
                {latestRequest.status === "pending_review" && (
                  <p className="text-xs text-muted-foreground">
                    Our Compliance team is reviewing your documents manually. You&apos;ll receive an email as soon as your tier is updated.
                  </p>
                )}
              </div>
            )}

            {!isPendingReview && (
              <form onSubmit={handleSubmit} className="pw-glass-hero p-5 sm:p-6 space-y-4">
                <div className="space-y-1.5">
                  <Label className="pw-label block">Target Upgrade Tier</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {currentTier < 2 && (
                      <button
                        type="button"
                        onClick={() => setTargetTier(2)}
                        className={`p-3 rounded-panel border text-left transition-colors ${
                          targetTier === 2
                            ? "border-brand-400 bg-brand-tint"
                            : "border-border bg-card hover:bg-muted/50"
                        }`}
                      >
                        <p className="text-sm font-extrabold text-foreground">Tier 2</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          ₦200,000 single · ₦500,000 daily · ₦500,000 max balance
                        </p>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTargetTier(3)}
                      className={`p-3 rounded-panel border text-left transition-colors ${
                        targetTier === 3
                          ? "border-brand-400 bg-brand-tint"
                          : "border-border bg-card hover:bg-muted/50"
                      }`}
                    >
                      <p className="text-sm font-extrabold text-foreground">Tier 3</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        ₦5,000,000+ daily · No hard wallet balance cap
                      </p>
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="pw-panel border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="upgrade-nin">11-Digit NIN</Label>
                    <Input
                      id="upgrade-nin"
                      inputMode="numeric"
                      maxLength={11}
                      value={nin}
                      onChange={(e) => setNin(e.target.value.replace(/\D/g, "").slice(0, 11))}
                      placeholder="12345678901"
                      className="pw-code"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="upgrade-gov-id-type">Government ID Type</Label>
                    <select
                      id="upgrade-gov-id-type"
                      value={govIdType}
                      onChange={(e) => setGovIdType(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                    >
                      {GOV_ID_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="upgrade-address">Residential Address</Label>
                  <Input
                    id="upgrade-address"
                    value={residentialAddress}
                    onChange={(e) => setResidentialAddress(e.target.value)}
                    placeholder="House number, street, city, state"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="upgrade-gov-id-file">Government ID (JPG, PNG, WEBP or PDF · max 15MB)</Label>
                  <Input
                    id="upgrade-gov-id-file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => setGovIdFile(e.target.files?.[0] || null)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="upgrade-proof-address-file">Proof of Address (Utility bill / Bank statement · max 15MB)</Label>
                  <Input
                    id="upgrade-proof-address-file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => setProofOfAddressFile(e.target.files?.[0] || null)}
                    required
                  />
                </div>

                {Number(targetTier) === 3 && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="upgrade-utility-bill-file">Recent Utility Bill (Last 3 months · max 15MB)</Label>
                      <Input
                        id="upgrade-utility-bill-file"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        onChange={(e) => setUtilityBillFile(e.target.files?.[0] || null)}
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="upgrade-selfie-file">Selfie Photo or Video Holding Your ID (JPG/PNG/MP4/MOV · max 15MB)</Label>
                      <Input
                        id="upgrade-selfie-file"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                        onChange={(e) => setSelfieLivenessFile(e.target.files?.[0] || null)}
                        required
                      />
                    </div>
                  </>
                )}

                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Uploaded documents are stored privately for Compliance review only. PayWaka never exposes your raw NIN in profile records.
                </p>

                <Button type="submit" disabled={submitting} className="w-full h-11 font-bold">
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Uploading &amp; Submitting...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>Submit Tier {targetTier} Upgrade Request</span>
                    </>
                  )}
                </Button>
              </form>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
