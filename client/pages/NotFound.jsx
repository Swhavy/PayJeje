import React from "react";
import {
  ArrowLeft,
  Compass,
  FileText,
  Home,
  LogIn,
  ShieldCheck,
  Smartphone,
  Store,
  UserPlus,
  Wallet,
  Wifi,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import {
  ReceiptPerforation,
  ReceiptRow,
  ReceiptRows,
  ReceiptStatusPill,
  ReceiptStrip,
  ReceiptWordmark,
} from "@/components/receipts/ReceiptParts";

export default function NotFound() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated } = useAuth();
  const userState = useSelector((state) => state?.user?.user) || {};

  const isSignedIn = Boolean(isAuthenticated || userState?.uid);
  const role = String(userState?.role || "").toLowerCase();
  const isMerchant = role === "vendor" && Boolean(userState?.vendorId);

  const primaryHref = isMerchant
    ? "/merchant/terminal"
    : isSignedIn
      ? "/dashboard"
      : "/";
  const primaryLabel = isMerchant
    ? "Merchant Terminal"
    : isSignedIn
      ? "Back to Dashboard"
      : "Back to Home";

  const quickLinks = isMerchant
    ? [
        { label: "POS Terminal", to: "/merchant/terminal", icon: Store },
        { label: "Meal Campaigns", to: "/merchant/meals", icon: Compass },
        { label: "Customer App", to: "/services/meals", icon: Smartphone },
        { label: "Merchant Sign-In", to: "/merchant/login", icon: LogIn },
      ]
    : isSignedIn
      ? [
          { label: "Buy Airtime", to: "/services/airtime", icon: Smartphone },
          { label: "Mobile Data", to: "/services/data", icon: Wifi },
          { label: "Wallet", to: "/wallet", icon: Wallet },
          { label: "Settings", to: "/settings", icon: ShieldCheck },
        ]
      : [
          { label: "Sign In", to: "/auth/login", icon: LogIn },
          { label: "Create Account", to: "/auth/register", icon: UserPlus },
          { label: "Terms", to: "/terms", icon: FileText },
          { label: "Privacy", to: "/privacy", icon: ShieldCheck },
        ];

  return (
    <div className="min-h-screen pw-app-canvas flex items-center justify-center px-4 py-8 pt-safe pb-safe">
      <div className="w-full max-w-md pw-glass-hero shadow-2xl overflow-hidden">
        <ReceiptStrip />

        <div className="p-6 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <ReceiptWordmark subtitle="ROUTE DIRECTORY" />
            <ReceiptStatusPill status="failed" label="404 • NOT FOUND" />
          </div>

          <div className="text-center space-y-2 py-2">
            <div className="inline-flex items-center justify-center h-16 w-16 rounded-2xl bg-brand-tint border border-brand-400/25 text-brand-400 pw-num text-2xl font-black shadow-sm">
              404
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground">
              Page Not Found
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-sm mx-auto">
              This PayWaka screen doesn&apos;t exist or may have moved. Use the shortcuts below to jump straight back in.
            </p>
          </div>

          <ReceiptPerforation />

          <ReceiptRows>
            <ReceiptRow
              label="Requested Path"
              value={location.pathname || "/"}
              code
            />
            <ReceiptRow
              label="Status"
              value="HTTP 404 • Unmapped Route"
            />
            <ReceiptRow
              label="Session"
              value={isSignedIn ? "Authenticated" : "Guest"}
              accent={isSignedIn}
            />
          </ReceiptRows>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Button asChild className="flex-1 h-11 rounded-pill font-bold">
              <Link to={primaryHref}>
                {isMerchant ? (
                  <Store className="w-4 h-4" />
                ) : (
                  <Home className="w-4 h-4" />
                )}
                <span>{primaryLabel}</span>
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(-1)}
              className="flex-1 h-11 rounded-pill font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Go Back</span>
            </Button>
          </div>

          <div className="pt-3 border-t border-border/70 space-y-2.5">
            <span className="pw-label block text-center">Quick Destinations</span>
            <div className="grid grid-cols-2 gap-2.5">
              {quickLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="pw-pressable pw-panel px-3 py-2.5 flex items-center gap-2.5 hover:border-brand-400/40 transition-colors"
                  >
                    <span className="pw-tile h-8 w-8 shrink-0">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-xs font-bold text-foreground truncate">
                      {item.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
