import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ScanLine,
  CheckCircle,
  AlertTriangle,
  XCircle,
  Receipt,
  Check,
  Copy,
  RefreshCw,
  Search,
  ShieldCheck,
  Building,
  AlertCircle,
  ArrowRight,
  Camera,
  CameraOff,
  SwitchCamera,
  Upload,
  X,
  Sparkles,
  Key,
} from "lucide-react";
import MerchantLayout from "@/components/MerchantLayout";
import MerchantFeedbackButton from "@/components/padi/MerchantFeedbackButton";
import useCloudfunc from "@/components/useCloudfunc";
import { toast } from "sonner";
import { useSelector } from "react-redux";
import { auth, db } from "@/firebaseConfig";
import { doc, onSnapshot, getDoc } from "firebase/firestore";
import { Html5Qrcode } from "html5-qrcode";

export default function MealMerchantTerminal() {
  const user = useSelector((state) => state.user?.user || {});
  const currentUid = user?.uid || auth.currentUser?.uid;

  const {
    validateMealVoucherForMerchant,
    redeemMealVoucherMerchant,
  } = useCloudfunc();

  // Active Merchant & Cashier Session
  const [selectedVendorId, setSelectedVendorId] = useState(user?.vendorId || null);
  const [cashierBranch, setCashierBranch] = useState(user?.vendorBranch || "Main Branch");
  const [cashierName, setCashierName] = useState(user?.cashierName || user?.userName || "Assigned Cashier");
  const [cashierRoleActive, setCashierRoleActive] = useState(user?.role === "vendor" || user?.role === "admin");
  const [isAdmin, setIsAdmin] = useState(user?.role === "admin" || user?.isAdmin === true);

  // Authoritative Vendor Profile from Firestore
  const [vendorData, setVendorData] = useState(null);

  // Authoritative real-time sync with user's Firestore profile
  useEffect(() => {
    let unSubDoc = null;

    const setupListener = (uid) => {
      if (!uid) return;
      const userRef = doc(db, "users", uid);
      unSubDoc = onSnapshot(userRef, async (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const role = d.role || "user";
          const adminFlag = role === "admin" || d.isAdmin === true;
          setIsAdmin(adminFlag);

          if (role === "vendor" && d.vendorId) {
            setCashierRoleActive(true);
            setSelectedVendorId(d.vendorId);
            if (d.vendorBranch) setCashierBranch(d.vendorBranch);
            if (d.cashierName) setCashierName(d.cashierName);
            else if (d.userName) setCashierName(d.userName);

            // Fetch vendor entity
            try {
              const vSnap = await getDoc(doc(db, "meal_vendors", d.vendorId));
              if (vSnap.exists()) {
                setVendorData({ id: d.vendorId, ...vSnap.data() });
              } else {
                setVendorData({ id: d.vendorId, name: d.vendorId, branches: [d.vendorBranch || "Main Branch"] });
              }
            } catch (err) {
              console.error("Failed to load vendor profile:", err);
            }
          } else if (adminFlag) {
            setCashierRoleActive(true);
            if (d.vendorId) {
              setSelectedVendorId(d.vendorId);
              try {
                const vSnap = await getDoc(doc(db, "meal_vendors", d.vendorId));
                if (vSnap.exists()) {
                  setVendorData({ id: d.vendorId, ...vSnap.data() });
                }
              } catch (err) { }
            }
          } else {
            setCashierRoleActive(false);
          }
        }
      });
    };

    if (currentUid) {
      setupListener(currentUid);
    } else {
      const unSubAuth = auth.onAuthStateChanged((fbUser) => {
        if (fbUser?.uid) {
          setupListener(fbUser.uid);
        }
      });
      return () => {
        unSubAuth();
        if (unSubDoc) unSubDoc();
      };
    }

    return () => {
      if (unSubDoc) unSubDoc();
    };
  }, [currentUid]);

  // Voucher Lookup & Input
  const [voucherCodeInput, setVoucherCodeInput] = useState("");
  const [customerClaimPin, setCustomerClaimPin] = useState("");
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const [validationError, setValidationError] = useState(null);

  // Bill Amount & Calculation
  const [billAmountInput, setBillAmountInput] = useState("");
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [redemptionSuccess, setRedemptionSuccess] = useState(null);
  const [redemptionError, setRedemptionError] = useState(null);
  const [copiedRef, setCopiedRef] = useState(false);

  // Live QR Code Camera Scanner State
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerFacingMode, setScannerFacingMode] = useState("environment"); // "environment" | "user"
  const [availableCameras, setAvailableCameras] = useState([]);
  const [selectedCameraIndex, setSelectedCameraIndex] = useState(0);
  const [scannerError, setScannerError] = useState(null);
  const [isScanningFile, setIsScanningFile] = useState(false);
  const html5QrCodeRef = useRef(null);
  const qrFileInputRef = useRef(null);
  const billInputRef = useRef(null);

  const selectedVendor = vendorData || {
    id: selectedVendorId || "merchant",
    name: vendorData?.name || selectedVendorId || "PayWaka Merchant",
    branch: cashierBranch,
    logoEmoji: vendorData?.logoEmoji || "🍗",
    logoUrl: vendorData?.logoUrl || null,
  };

  // Perform Server-Side Voucher Validation
  const executeVoucherValidation = async (codeToValidate) => {
    const cleanCode = (codeToValidate || voucherCodeInput).trim().toUpperCase();
    if (!cleanCode) {
      toast.warning("Please enter or scan a voucher code.");
      return;
    }

    setIsValidating(true);
    setValidationResult(null);
    setValidationError(null);
    setRedemptionSuccess(null);
    setRedemptionError(null);

    try {
      const res = await validateMealVoucherForMerchant({
        voucherCodeOrId: cleanCode,
        vendorId: selectedVendorId,
      });

      if (res?.success) {
        setValidationResult(res);
        // Never assume minimum spend — require the cashier to enter the actual meal price at counter
        setBillAmountInput("");
        setCustomerClaimPin("");
        toast.success("Voucher verified!", {
          description: `Enter customer meal price (min. ₦${Number(res.voucher?.minSpendNaira || 0).toLocaleString()}) and 4-digit PIN to apply ₦${Number(res.voucher?.discountNaira || 0).toLocaleString()} off.`,
        });
        setTimeout(() => billInputRef.current?.focus(), 80);
      } else {
        throw new Error(res?.message || "Validation failed.");
      }
    } catch (err) {
      console.error("Voucher validation error:", err);
      const friendly =
        err?.message?.replace(/^FirebaseError:\s*/, "") ||
        "Could not validate voucher. Please check the code and try again.";
      setValidationError(friendly);
      toast.error(friendly);
    } finally {
      setIsValidating(false);
    }
  };

  const handleValidateVoucher = (e) => {
    if (e) e.preventDefault();
    executeVoucherValidation(voucherCodeInput);
  };

  // Safe helper to stop & clear Html5Qrcode without ever throwing synchronous "Cannot stop, scanner is not running or paused"
  const safeStopScanner = async (instance) => {
    if (!instance) return;
    try {
      const state = typeof instance.getState === "function" ? instance.getState() : null;
      if (instance.isScanning || state === 2 || state === 3) {
        await instance.stop();
      }
    } catch (_) {
      // Ignore stop errors if scanner had not entered RUNNING/PAUSED state
    }
    try {
      instance.clear();
    } catch (_) { }
  };

  const handleDecodedQrText = async (decodedText, scannerInstance) => {
    if (navigator.vibrate) navigator.vibrate(100);

    let code = String(decodedText || "").trim();
    try {
      const parsed = JSON.parse(decodedText);
      if (parsed.voucherCode) code = parsed.voucherCode;
      else if (parsed.code) code = parsed.code;
    } catch (_) { }

    const normalizedCode = code.toUpperCase();
    setVoucherCodeInput(normalizedCode);
    toast.success(`QR Scanned: ${normalizedCode}`);

    await safeStopScanner(scannerInstance || html5QrCodeRef.current);
    html5QrCodeRef.current = null;
    setIsScannerOpen(false);
    executeVoucherValidation(normalizedCode);
  };

  // QR Camera Scanner Controller (with multi-camera enumeration & PC/Mobile fallback)
  useEffect(() => {
    let isCancelled = false;

    if (!isScannerOpen) {
      return undefined;
    }

    setScannerError(null);

    const timer = setTimeout(async () => {
      if (isCancelled) return;

      // Check browser mediaDevices support (Mobile browsers block live getUserMedia on non-HTTPS LAN IPs)
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        setScannerError(
          "Live video streaming is blocked by your mobile browser on non-HTTPS connections. Use 'Snap QR with Phone Camera' below to scan immediately!"
        );
        return;
      }

      try {
        await safeStopScanner(html5QrCodeRef.current);
        const html5QrCode = new Html5Qrcode("terminal-qr-reader");
        html5QrCodeRef.current = html5QrCode;

        const scanConfig = {
          fps: 12,
          qrbox: { width: 230, height: 230 },
          aspectRatio: 1.0,
        };

        let cameras = [];
        try {
          cameras = (await Html5Qrcode.getCameras()) || [];
        } catch (_) {
          cameras = [];
        }

        if (isCancelled) {
          await safeStopScanner(html5QrCode);
          return;
        }

        setAvailableCameras(cameras);

        const onScanSuccess = (decodedText) => {
          handleDecodedQrText(decodedText, html5QrCode);
        };

        // Determine best camera constraint
        const startWithTimeout = (target, config, onSuccess, onError, timeoutMs = 6000) => {
          return Promise.race([
            html5QrCode.start(target, config, onSuccess, onError),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error("Camera initialization timed out.")), timeoutMs)
            ),
          ]);
        };

        if (cameras.length === 1) {
          // Single-camera device (e.g. PC laptop webcam): bind directly to its ID so it never fails on 'environment'
          await startWithTimeout(cameras[0].id, scanConfig, onScanSuccess, () => { });
        } else if (cameras.length > 1) {
          const safeIdx = selectedCameraIndex < cameras.length ? selectedCameraIndex : 0;
          await startWithTimeout(cameras[safeIdx].id, scanConfig, onScanSuccess, () => { });
        } else {
          // Fallback to facingMode with automatic user-camera fallback
          try {
            await startWithTimeout({ facingMode: scannerFacingMode }, scanConfig, onScanSuccess, () => { });
          } catch (_) {
            const fallbackMode = scannerFacingMode === "environment" ? "user" : "environment";
            await startWithTimeout({ facingMode: fallbackMode }, scanConfig, onScanSuccess, () => { });
          }
        }
      } catch (err) {
        console.error("QR Scanner initialization error:", err);
        if (!isCancelled) {
          setScannerError(
            "Live camera stream unavailable or timed out. Tap 'Snap QR with Phone Camera' below or type the code manually."
          );
        }
      }
    }, 200);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
      const instance = html5QrCodeRef.current;
      html5QrCodeRef.current = null;
      safeStopScanner(instance);
    };
  }, [isScannerOpen, scannerFacingMode, selectedCameraIndex]);

  const toggleCameraFacingMode = async () => {
    if (availableCameras.length <= 1) {
      toast.info("Only 1 camera was detected on this device.");
      return;
    }

    const instance = html5QrCodeRef.current;
    html5QrCodeRef.current = null;
    await safeStopScanner(instance);

    if (availableCameras.length > 1) {
      setSelectedCameraIndex((prev) => (prev + 1) % availableCameras.length);
    } else {
      setScannerFacingMode((prev) => (prev === "environment" ? "user" : "environment"));
    }
  };

  const handleCloseScanner = async () => {
    const instance = html5QrCodeRef.current;
    html5QrCodeRef.current = null;
    await safeStopScanner(instance);
    setIsScannerOpen(false);
  };

  // Helper to downscale huge smartphone camera photos (12MP-50MP) before feeding to Html5Qrcode.
  // This prevents mobile browsers from crashing/reloading due to high memory canvas allocation.
  const downscaleImageForQrScan = (file, maxDimension = 1000) => {
    return new Promise((resolve) => {
      if (!file || !file.type.startsWith("image/")) {
        return resolve(file);
      }
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        let { width, height } = img;
        if (width <= maxDimension && height <= maxDimension) {
          return resolve(file);
        }
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
        try {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(file);
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (blob) => {
              if (!blob) return resolve(file);
              const downscaledFile = new File([blob], file.name || "qr_snap.jpg", {
                type: "image/jpeg",
                lastModified: Date.now(),
              });
              resolve(downscaledFile);
            },
            "image/jpeg",
            0.85
          );
        } catch (_) {
          resolve(file);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      img.src = objectUrl;
    });
  };

  // Native Phone Camera / Image File QR Decoder (works even on HTTP LAN on mobile phones!)
  const handleQrImageFileScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanningFile(true);
    setScannerError(null);

    try {
      const liveInstance = html5QrCodeRef.current;
      html5QrCodeRef.current = null;
      await safeStopScanner(liveInstance);

      // Downscale photo on an offscreen canvas to avoid mobile OOM tab crash
      const optimizedFile = await downscaleImageForQrScan(file, 1000);

      const fileScanner = new Html5Qrcode("terminal-qr-reader");
      const decodedText = await fileScanner.scanFile(optimizedFile, false);
      try {
        fileScanner.clear();
      } catch (_) { }

      await handleDecodedQrText(decodedText, null);
    } catch (err) {
      console.error("QR Image scan error:", err);
      setScannerError(
        "Could not detect a clear QR code in that photo. Please hold the camera steady over the QR code and try again."
      );
      toast.error("No QR code detected in photo. Try again or enter the 4-character voucher code manually.");
    } finally {
      setIsScanningFile(false);
      if (e.target) e.target.value = "";
    }
  };

  // Bill & PIN Calculations (strictly require explicit cashier meal price input)
  const rawBillTrimmed = String(billAmountInput ?? "").trim();
  const hasEnteredBill = rawBillTrimmed !== "";
  const billAmount = hasEnteredBill ? Number(rawBillTrimmed) : 0;
  const minSpend = Number(validationResult?.voucher?.minSpendNaira || 0);
  const nominalDiscount = Number(validationResult?.voucher?.discountNaira || 0);
  const isBillBelowMinSpend =
    hasEnteredBill && (!Number.isFinite(billAmount) || billAmount <= 0 || billAmount < minSpend);
  const isBillValid =
    hasEnteredBill && Number.isFinite(billAmount) && billAmount >= minSpend && billAmount > 0;
  const actualDiscount = isBillValid ? Math.min(nominalDiscount, billAmount) : 0;
  const finalPayable = isBillValid ? Math.max(0, billAmount - actualDiscount) : Math.max(0, billAmount);
  const isPinValid = /^\d{4}$/.test(customerClaimPin.trim());
  const canSettle = isBillValid && isPinValid;

  const handleAttemptProceedToSettle = () => {
    if (!hasEnteredBill) {
      toast.error("Please enter the customer's meal price (₦) before applying this discount.");
      billInputRef.current?.focus();
      return;
    }
    if (!Number.isFinite(billAmount) || billAmount <= 0) {
      toast.error("Discount rejected: Please enter a valid positive meal price.");
      billInputRef.current?.focus();
      return;
    }
    if (billAmount < minSpend) {
      toast.error(
        `Discount rejected: Customer meal price (₦${billAmount.toLocaleString()}) is below the minimum spend of ₦${minSpend.toLocaleString()}.`,
      );
      billInputRef.current?.focus();
      return;
    }
    if (!isPinValid) {
      toast.error("Please enter the customer's 4-digit voucher claim PIN.");
      return;
    }
    setShowConfirmModal(true);
  };

  // Execute Final Atomic Redemption
  const handleExecuteRedemption = async () => {
    if (!validationResult?.voucher || !canSettle) return;

    setIsRedeeming(true);
    setRedemptionError(null);

    try {
      const idempotencyKey = `red_${selectedVendorId}_${validationResult.voucher.id}_${Date.now()}`;
      const res = await redeemMealVoucherMerchant({
        voucherCodeOrId: validationResult.voucher.id,
        vendorId: selectedVendorId,
        vendorBranch: cashierBranch,
        billAmountNaira: billAmount,
        voucherPin: customerClaimPin.trim() || undefined,
        idempotencyKey,
      });

      if (res?.success) {
        setRedemptionSuccess(res);
        setShowConfirmModal(false);
        setValidationResult(null);
        setVoucherCodeInput("");
        setCustomerClaimPin("");
        toast.success("Meal Voucher successfully redeemed!");
      } else {
        throw new Error(res?.message || "Failed to redeem voucher.");
      }
    } catch (err) {
      console.error("Redemption error:", err);
      const friendly =
        err?.message?.replace(/^FirebaseError:\s*/, "") ||
        "Redemption failed. Please verify the bill total and PIN.";
      setRedemptionError(friendly);
      toast.error(friendly);
    } finally {
      setIsRedeeming(false);
    }
  };

  const handleResetTerminal = () => {
    setValidationResult(null);
    setValidationError(null);
    setRedemptionSuccess(null);
    setRedemptionError(null);
    setVoucherCodeInput("");
    setCustomerClaimPin("");
    setBillAmountInput("");
  };

  return (
    <MerchantLayout
      activeTab="terminal"
      vendorInfo={selectedVendor}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Terminal Sub-Header & Live Operational Context */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/60">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight flex items-center gap-2">
              <ScanLine className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              <span>Cashier Redemption POS</span>
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live counter verification, customer QR scanning, and atomic voucher redemption.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            <MerchantFeedbackButton className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl pw-panel hover:bg-muted text-xs font-semibold text-brand-400 transition shadow-sm" />
            <Link
              to="/merchant/meals"
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl pw-panel hover:bg-muted text-xs font-semibold text-foreground transition shadow-sm"
            >
              <span>View Marketing Campaigns</span>
              <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
            </Link>
          </div>
        </div>

        {/* CASHIER OPERATIONAL STATUS BAR */}
        <div className="pw-glass-hero w-full p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-2xl flex-shrink-0 shadow-inner overflow-hidden">
              {selectedVendor.logoUrl ? (
                <img src={selectedVendor.logoUrl} alt={selectedVendor.name} className="w-full h-full object-cover" />
              ) : (
                <span>{selectedVendor.logoEmoji || "🍗"}</span>
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-foreground">
                  {selectedVendor.name}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${cashierRoleActive
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                      : "bg-muted text-muted-foreground border border-border"
                    }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${cashierRoleActive ? "bg-emerald-500 dark:bg-emerald-400 animate-pulse" : "bg-muted-foreground"
                      }`}
                  />
                  {cashierRoleActive ? "POS Ready" : "Terminal Inactive"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
                <Building className="w-3.5 h-3.5 text-muted-foreground/70" />
                <span className="text-foreground/85">{cashierBranch}</span>
                <span className="text-muted-foreground/50">•</span>
                <span>Staff: <strong className="text-foreground font-semibold">{cashierName}</strong></span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsScannerOpen(true)}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-md shadow-emerald-600/20 active:scale-95 flex items-center gap-1.5"
            >
              <Camera className="w-4 h-4" />
              <span>Scan Customer QR</span>
            </button>
          </div>
        </div>

        {/* =========================================================================
            LIVE CAMERA QR SCANNER VIEWPORT MODAL
            ========================================================================= */}
        {isScannerOpen && (
          <div className="fixed inset-0 z-50 bg-black/65 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
            <div className="pw-glass-hero w-full max-w-md bg-card/95 p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Live Customer QR Scanner</h3>
                    <p className="text-[11px] text-muted-foreground">Aim camera at customer voucher ticket</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {availableCameras.length > 1 ? (
                    <button
                      onClick={toggleCameraFacingMode}
                      className="p-2 rounded-lg pw-panel hover:bg-muted text-muted-foreground hover:text-foreground transition"
                      title="Flip Camera (Front/Rear)"
                      aria-label="Flip Camera"
                    >
                      <SwitchCamera className="w-4 h-4" />
                    </button>
                  ) : availableCameras.length === 1 ? (
                    <span className="text-[10px] text-muted-foreground px-2 py-1 bg-muted rounded border border-border select-none">
                      1 Cam
                    </span>
                  ) : null}
                  <button
                    onClick={handleCloseScanner}
                    className="p-2 rounded-lg pw-panel hover:bg-muted text-muted-foreground hover:text-foreground transition"
                    title="Close Scanner"
                    aria-label="Close Scanner"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Viewport Frame */}
              <div className="relative w-full aspect-square max-h-[320px] rounded-2xl overflow-hidden bg-black border border-border flex items-center justify-center">
                <div id="terminal-qr-reader" className="w-full h-full object-cover" />

                {/* Laser Sweep Guide Overlay */}
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-56 h-56 border-2 border-emerald-400/80 rounded-2xl relative overflow-hidden shadow-[0_0_20px_rgba(16,185,129,0.3)]">
                    <div className="w-full h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent absolute top-0 animate-[bounce_2s_ease-in-out_infinite]" />
                  </div>
                </div>
              </div>

              {scannerError && (
                <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-xl text-xs text-destructive">
                  {scannerError}
                </div>
              )}

              {/* Mobile Phone Native Camera / QR Photo Capture Fallback (No capture="environment" to prevent OS tab kill) */}
              <input
                type="file"
                ref={qrFileInputRef}
                onChange={handleQrImageFileScan}
                accept="image/*"
                className="hidden"
              />
              <button
                type="button"
                onClick={() => qrFileInputRef.current?.click()}
                disabled={isScanningFile}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95"
              >
                {isScanningFile ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                    <span>Decoding QR Photo...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Snap QR with Phone Camera / Upload Image</span>
                  </>
                )}
              </button>

              <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
                <span>Hold voucher ticket steady</span>
                <button
                  onClick={handleCloseScanner}
                  className="font-bold text-foreground hover:opacity-80"
                >
                  Cancel / Type Manually
                </button>
              </div>
            </div>
          </div>
        )}

        {/* REDEMPTION SUCCESS STATE */}
        {redemptionSuccess && (
          <div className="pw-glass-hero w-full border-emerald-500/40 p-6 sm:p-8 flex flex-col items-center text-center gap-5 shadow-[0_8px_32px_rgba(16,185,129,0.12)] animate-fadeIn">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.25)] animate-pulse">
              <CheckCircle className="w-10 h-10" />
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/25">
                Redemption Completed
              </span>
              <h2 className="pw-num text-2xl font-black text-foreground tracking-tight mt-2">
                ₦{(redemptionSuccess.discountNaira ?? redemptionSuccess.discountAppliedNaira ?? 0).toLocaleString()} Discount Applied
              </h2>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Customer voucher verified and discount deducted from final bill.
              </p>
            </div>

            {/* Receipt Summary Card */}
            <div className="w-full max-w-md pw-panel rounded-2xl p-5 flex flex-col gap-3 text-xs text-left shadow-inner">
              <div className="flex justify-between items-center pb-2 border-b border-border/60">
                <span className="text-muted-foreground">Transaction Ref</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-bold text-foreground">
                    {redemptionSuccess.redemptionReference}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(redemptionSuccess.redemptionReference);
                      setCopiedRef(true);
                      toast.success("Reference copied");
                      setTimeout(() => setCopiedRef(false), 2000);
                    }}
                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition"
                  >
                    {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-between">
                <span className="text-muted-foreground">Gross Bill</span>
                <span className="pw-num font-bold text-foreground">
                  ₦{redemptionSuccess.billAmountNaira?.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span className="font-medium">Promotional Discount</span>
                <span className="pw-num font-black">
                  -₦{(redemptionSuccess.discountNaira ?? redemptionSuccess.discountAppliedNaira ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-border/60 text-sm font-bold text-foreground">
                <span>Customer Amount Due:</span>
                <span className="pw-num text-xl font-black text-emerald-600 dark:text-emerald-400">
                  ₦{redemptionSuccess.finalPayableNaira?.toLocaleString()}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleResetTerminal}
              className="w-full max-w-md py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs transition shadow-lg shadow-emerald-600/20 active:scale-95 flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Next Customer in Queue</span>
            </button>
          </div>
        )}

        {/* MAIN VOUCHER LOOKUP & COUNTER VERIFICATION FORM */}
        {!redemptionSuccess && (
          <div className="pw-glass-hero w-full p-5 sm:p-7 flex flex-col gap-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
                  <ScanLine className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <span>Customer Voucher Lookup</span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  Scan customer QR or enter ticket voucher code manually.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsScannerOpen(true)}
                className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-xl pw-panel hover:bg-muted text-xs font-bold text-emerald-600 dark:text-emerald-400 transition"
              >
                <Camera className="w-4 h-4" />
                <span>Open Scanner</span>
              </button>
            </div>

            <form onSubmit={handleValidateVoucher} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={voucherCodeInput}
                  onChange={(e) => setVoucherCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter PWK-XXXX-YYYY or Voucher Code..."
                  className="pw-input pl-10 pr-4 py-3 text-sm font-mono font-bold"
                />
              </div>

              <button
                type="submit"
                disabled={isValidating || !voucherCodeInput.trim()}
                className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold transition-all shadow-md shadow-emerald-600/20 active:scale-95 flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {isValidating ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Validating...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Verify Voucher</span>
                  </>
                )}
              </button>
            </form>

            {/* VALIDATION ERROR DISPLAY */}
            {validationError && (
              <div className="w-full bg-destructive/10 border border-destructive/30 rounded-2xl p-4 flex items-start gap-3 text-destructive text-xs shadow-sm">
                <XCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-bold">Voucher Lookup Failed</span>
                  <span>{validationError}</span>
                </div>
              </div>
            )}

            {/* VALIDATION SUCCESS & BILL ENTRY PANEL */}
            {validationResult && validationResult.voucher && (
              <div className="w-full pw-panel border-emerald-500/35 rounded-2xl p-5 sm:p-6 flex flex-col gap-5 shadow-md animate-fadeIn">
                <div className="flex items-center justify-between pb-3 border-b border-border/60">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      Voucher Valid & Active
                    </span>
                  </div>
                  <span className="pw-code text-xs font-mono font-bold text-foreground">
                    {validationResult.voucher.voucherCode}
                  </span>
                </div>

                {/* Offer Details */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="pw-card p-3">
                    <span className="text-[11px] text-muted-foreground block">Promotional Discount</span>
                    <span className="pw-num text-lg font-black text-emerald-600 dark:text-emerald-400">
                      ₦{validationResult.voucher.discountNaira.toLocaleString()}
                    </span>
                  </div>
                  <div className="pw-card p-3">
                    <span className="text-[11px] text-muted-foreground block">Min. Bill Spend</span>
                    <span className="pw-num text-lg font-black text-foreground">
                      ₦{validationResult.voucher.minSpendNaira.toLocaleString()}
                    </span>
                  </div>
                  <div className="pw-card p-3">
                    <span className="text-[11px] text-muted-foreground block">Offer Title</span>
                    <span className="text-xs font-bold text-foreground truncate block mt-1">
                      {validationResult.voucher.title || "Meal Discount"}
                    </span>
                  </div>
                </div>

                {/* Counter Bill Entry & 4-Digit Claim PIN Verification */}
                <div className="space-y-4 pt-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground flex items-center justify-between">
                        <span>Customer Meal / Order Price (₦)</span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          Required
                        </span>
                      </label>
                      <input
                        ref={billInputRef}
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={billAmountInput}
                        onChange={(e) => setBillAmountInput(e.target.value)}
                        onWheel={(e) => e.currentTarget.blur()}
                        placeholder={`Enter actual meal price (min. ₦${minSpend.toLocaleString()})`}
                        className={`pw-input px-4 py-3 text-lg font-mono font-black ${
                          isBillBelowMinSpend ? "border-destructive/60 focus:border-destructive" : ""
                        }`}
                      />
                      <p className="text-[10px] text-muted-foreground">
                        Must be at least ₦{minSpend.toLocaleString()} for the ₦{nominalDiscount.toLocaleString()} discount to apply.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Key className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>4-Digit Customer Claim PIN</span>
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          Required
                        </span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="\d{4}"
                        maxLength={4}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        value={customerClaimPin}
                        onChange={(e) => setCustomerClaimPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                        placeholder="•••• (4-digit PIN)"
                        className="pw-input px-4 py-3 text-lg font-mono font-black tracking-[0.25em] text-emerald-600 dark:text-emerald-400 placeholder:tracking-normal"
                      />
                      <p className="text-[10px] text-muted-foreground">
                        Ask customer for the 4-digit PIN displayed on their voucher ticket to confirm presence.
                      </p>
                    </div>
                  </div>

                  {!hasEnteredBill && (
                    <div className="p-3 rounded-xl pw-card text-xs text-muted-foreground flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                      <span>
                        Enter the customer&apos;s meal price above to check eligibility (minimum spend:{" "}
                        <strong className="text-foreground">₦{minSpend.toLocaleString()}</strong>).
                      </span>
                    </div>
                  )}

                  {isBillBelowMinSpend && (
                    <div
                      data-testid="meal-discount-rejected-banner"
                      className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/35 text-xs text-destructive flex items-start gap-2.5"
                    >
                      <XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <strong className="block font-bold">Discount Rejected — Below Minimum Spend</strong>
                        <span>
                          Customer meal price (₦{(Number.isFinite(billAmount) ? billAmount : 0).toLocaleString()}) is below the required minimum spend of ₦{minSpend.toLocaleString()} for this ₦{nominalDiscount.toLocaleString()} voucher.
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Discount Computation Preview */}
                  {isBillValid && (
                    <div className="pw-card rounded-2xl p-4 flex flex-col gap-2.5 text-xs">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Original Bill Total</span>
                        <span className="pw-num font-bold text-foreground">₦{billAmount.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                        <span>Promotional Discount Applied</span>
                        <span className="pw-num font-black">-₦{actualDiscount.toLocaleString()}</span>
                      </div>
                      <div className="pt-2 border-t border-border/60 flex justify-between items-center text-sm font-bold text-foreground">
                        <span>Customer Amount Due:</span>
                        <span className="pw-num text-2xl font-black text-emerald-600 dark:text-emerald-400">
                          ₦{finalPayable.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleResetTerminal}
                      className="px-4 py-3 rounded-xl pw-card hover:bg-muted text-xs font-bold text-foreground transition"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={handleAttemptProceedToSettle}
                      className={`flex-1 py-3 rounded-xl font-black text-xs transition active:scale-95 flex items-center justify-center gap-2 ${
                        canSettle
                          ? "bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/20"
                          : isBillBelowMinSpend
                            ? "bg-destructive/15 hover:bg-destructive/20 border border-destructive/35 text-destructive"
                            : "bg-emerald-600/75 hover:bg-emerald-600 text-white/95"
                      }`}
                    >
                      <span>
                        {isBillValid
                          ? `Proceed to Redeem (Customer Pays: ₦${finalPayable.toLocaleString()})`
                          : isBillBelowMinSpend
                            ? `Discount Rejected (Min. ₦${minSpend.toLocaleString()})`
                            : "Enter Meal Price to Redeem"}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* CONFIRMATION MODAL */}
        {showConfirmModal && (
          <div className="fixed inset-0 z-50 bg-black/65 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
            <div className="pw-glass-hero w-full max-w-md bg-card/95 p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <h3 className="text-sm font-bold text-foreground">Confirm Voucher Redemption</h3>
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="pw-panel rounded-2xl p-4 flex flex-col gap-2.5 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Voucher Token</span>
                  <span className="font-mono font-bold text-foreground">
                    {validationResult?.voucher?.voucherCode}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Customer Claim PIN</span>
                  <span className="font-mono font-black tracking-widest text-emerald-600 dark:text-emerald-400">
                    {customerClaimPin}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Merchant Branch</span>
                  <span className="font-semibold text-foreground">{cashierBranch}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Bill Total</span>
                  <span className="pw-num font-bold text-foreground">₦{billAmount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>Promotional Discount</span>
                  <span className="pw-num font-black">-₦{actualDiscount.toLocaleString()}</span>
                </div>
                <div className="pt-2 border-t border-border/60 flex justify-between items-center text-sm font-bold text-foreground">
                  <span>Customer Amount Due:</span>
                  <span className="pw-num text-xl font-black text-emerald-600 dark:text-emerald-400">
                    ₦{finalPayable.toLocaleString()}
                  </span>
                </div>
              </div>

              {redemptionError && (
                <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive">
                  {redemptionError}
                </div>
              )}

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  disabled={isRedeeming}
                  className="flex-1 py-3 rounded-xl pw-panel hover:bg-muted text-xs font-bold text-foreground transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteRedemption}
                  disabled={isRedeeming}
                  className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black text-white shadow-lg shadow-emerald-600/20 active:scale-95 flex items-center justify-center gap-2"
                >
                  {isRedeeming ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <span>Confirm Redemption</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </MerchantLayout>
  );
}
