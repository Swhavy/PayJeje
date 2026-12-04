import "./global.css";

import { Toaster } from "@/components/ui/toaster";
import { Suspense, lazy, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import { Provider } from "react-redux";
import store, { persistor } from "@/Features/store.js";
import { PersistGate } from "redux-persist/integration/react";

// Core Shell & Guards
import { AuthProvider } from "@/components/AuthProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import { NetworkStatusProvider } from "@/components/NetworkStatusProvider";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import ProtectedRoute from "@/components/ProtectedRoute";
import SpinnerProvider from "@/components/SpinnerProvider";
import PaywakaLoader from "@/components/ui/PaywakaLoader";
import { FEATURES } from "@/lib/featureFlags";
import MerchantRoute from "./components/MerchantRoute";
import AdminRoute from "./components/AdminRoute";

// Eager Public Entry & Fallback
import HomePage from "./pages/Index";
import NotFound from "./pages/NotFound";

// Lazy-Loaded Auth, Dashboard & Secondary Routes (reduces initial main bundle size)
const Login = lazy(() => import("./pages/auth/Login"));
const SignupFlow = lazy(() => import("./pages/auth/pegister"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const ForgotPassword = lazy(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword"));
const VerifyIdentity = lazy(() => import("./pages/auth/VerifyIdentity"));
const UpgradeKyc = lazy(() => import("./pages/auth/UpgradeKyc"));
const LegalPage = lazy(() => import("./pages/LegalPage"));
const FeesPage = lazy(() => import("./pages/FeesPage"));
const ProposalDocument = lazy(() => import("@/pages/pitch.jsx"));
const AccountDetailsCard = lazy(() => import("@/components/AccountDetailsCard.jsx"));
const BillHistory = lazy(() => import("@/pages/BillHistory.jsx"));
const TransactionChart = lazy(() => import("@/components/HistoryChart.jsx"));
const NotificationsPage = lazy(() => import("@/components/NotificationPage.jsx"));
const PaymentSuccessAnimation = lazy(() => import("@/pages/animate.jsx"));
const Transactions = lazy(() => import("@/components/Transactions"));
const PaymentConfirmation = lazy(() => import("./pages/PaymentConfirmation"));
const Wallet = lazy(() => import("./pages/Wallet"));
const BankCombobox = lazy(() => import("./pages/wall"));
const WithdrawalStatePage = lazy(() => import("./pages/WithdrawalStatePage"));
const Earn = lazy(() => import("./pages/Earn"));
const Referrals = lazy(() => import("./pages/Referrals"));
const Settings = lazy(() => import("./pages/Settings"));
const DataPreference = lazy(() => import("@/pages/DataPreference"));
const PaymentSuccesful = lazy(() => import("@/pages/PaymentSuccesful"));
const Receipts = lazy(() => import("@/pages/Receipts"));
const VerifyReceipt = lazy(() => import("@/pages/VerifyReceipt"));

// Lazy Service, Merchant & Admin Pages
const Airtime = lazy(() => import("./pages/services/Airtime"));
const DataPlans = lazy(() => import("./pages/services/DataPlans"));
const GiftCards = lazy(() => import("./pages/services/GiftCards"));
const Bills = lazy(() => import("./pages/services/Bills"));
const Meals = lazy(() => import("./pages/services/Meals"));
const MealCouponDetail = lazy(() => import("./pages/services/MealCouponDetail"));
const MealVoucherTicket = lazy(() => import("./pages/services/MealVoucherTicket"));
const MyMealVouchers = lazy(() => import("./pages/services/MyMealVouchers"));
const MealMerchantTerminal = lazy(() => import("./pages/services/MealMerchantTerminal"));
const MealMerchantDashboard = lazy(() => import("./pages/services/MealMerchantDashboard"));
const MerchantLogin = lazy(() => import("./pages/auth/MerchantLogin"));
const AdminMerchantProvisioning = lazy(() => import("./pages/admin/AdminMerchantProvisioning"));
const AdminDataPricing = lazy(() => import("./pages/admin/AdminDataPricing"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const PadiDisputes = lazy(() => import("./pages/PadiDisputes"));
const AdminDisputes = lazy(() => import("./pages/admin/AdminDisputes"));

const queryClient = new QueryClient();

const LegacySignupRedirect = () => {
  const { referredBy } = useParams();
  return (
    <Navigate
      to={referredBy ? `/auth/register/${referredBy}` : "/auth/register"}
      replace
    />
  );
};

const NumberInputWheelGuard = () => {
  useEffect(() => {
    const handleWheel = () => {
      const el = document.activeElement;
      if (el && el.tagName === "INPUT" && el.type === "number") {
        el.blur();
      }
    };
    document.addEventListener("wheel", handleWheel, { passive: true, capture: true });
    return () => document.removeEventListener("wheel", handleWheel, { capture: true });
  }, []);
  return null;
};

const App = () => (
  <ThemeProvider>
    <AppErrorBoundary>
      <NetworkStatusProvider>
        <BrowserRouter>
          <NumberInputWheelGuard />
          <Provider store={store}>
            <PersistGate
              loading={<PaywakaLoader variant="overlay" label="Loading PayWaka..." />}
              persistor={persistor}
            >
              <SpinnerProvider>
                <QueryClientProvider client={queryClient}>
                  <TooltipProvider>
                    <Toaster />
                    <Sonner />
                    <AuthProvider>
                      <Suspense
                        fallback={
                          <PaywakaLoader variant="overlay" label="Loading PayWaka..." />
                        }
                      >
                        <Routes>
                        {/* Public Routes */}
                        <Route path="/" element={<HomePage />} />
                        <Route path="/auth/login" element={<Login />} />
                        <Route path="/auth/forgot-password" element={<ForgotPassword />} />
                        <Route path="/auth/reset-password" element={<ResetPassword />} />
                        <Route path="/auth/action" element={<ResetPassword />} />
                        <Route path="/__/auth/action" element={<ResetPassword />} />
                        <Route path="/merchant/login" element={<MerchantLogin />} />
                    <Route
                      path="/auth/signUp/:referredBy?"
                      element={<LegacySignupRedirect />}
                    />
                    <Route
                      path="/auth/register/:referredBy?"
                      element={<SignupFlow />}
                    />
                    <Route
                      path="/auth/verify-kyc"
                      element={
                        <ProtectedRoute>
                          <VerifyIdentity />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/auth/upgrade-kyc"
                      element={
                        <ProtectedRoute>
                          <UpgradeKyc />
                        </ProtectedRoute>
                      }
                    />
                    <Route path="/terms" element={<LegalPage initialTab="terms" />} />
                    <Route path="/privacy" element={<LegalPage initialTab="privacy" />} />
                    <Route path="/refund-policy" element={<LegalPage initialTab="refund" />} />
                    <Route path="/refund" element={<Navigate to="/refund-policy" replace />} />
                    <Route path="/fees" element={<FeesPage />} />
                    <Route path="/verify" element={<VerifyReceipt />} />
                    <Route path="/verify/:ref" element={<VerifyReceipt />} />
                    <Route
                      path="pitch"
                      element={
                        <AdminRoute>
                          <ProposalDocument />
                        </AdminRoute>
                      }
                    />
                    {/* Protected Routes */}
                    <Route
                      path="/earn"
                      element={
                        <ProtectedRoute>
                          <Earn />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/animate"
                      element={
                        <ProtectedRoute>
                          <PaymentSuccessAnimation />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/services/airtime"
                      element={
                        <ProtectedRoute>
                          <Airtime />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/services/data"
                      element={
                        <ProtectedRoute>
                          <DataPlans />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/services/data-plans"
                      element={
                        <ProtectedRoute>
                          <DataPlans />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/admin"
                      element={
                        <AdminRoute>
                          <AdminDashboard />
                        </AdminRoute>
                      }
                    />
                    <Route
                      path="/admin/data-pricing"
                      element={
                        <AdminRoute requiredPermission="pricing:read">
                          <AdminDataPricing />
                        </AdminRoute>
                      }
                    />
                    <Route
                      path="/support/disputes"
                      element={
                        <ProtectedRoute>
                          <PadiDisputes />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/admin/disputes"
                      element={
                        <AdminRoute requiredPermission="disputes:read">
                          <AdminDisputes />
                        </AdminRoute>
                      }
                    />
                    <Route
                      path="/admin/merchants/provision"
                      element={
                        <AdminRoute requiredPermission="merchants:read">
                          <AdminMerchantProvisioning />
                        </AdminRoute>
                      }
                    />
                    <Route
                      path="/admin/merchants"
                      element={
                        <AdminRoute requiredPermission="merchants:read">
                          <AdminMerchantProvisioning />
                        </AdminRoute>
                      }
                    />
                    <Route
                      path="/Receipts/:id/:uid"
                      element={<Receipts />}
                    />
                    <Route
                      path="/services/giftcards"
                      element={
                        FEATURES.GIFT_CARDS ? (
                          <ProtectedRoute>
                            <GiftCards />
                          </ProtectedRoute>
                        ) : (
                          <Navigate to="/dashboard" replace />
                        )
                      }
                    />
                    <Route
                      path="/Transactions"
                      element={
                        <ProtectedRoute>
                          <Transactions />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/billhistory"
                      element={
                        <ProtectedRoute>
                          <BillHistory />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/transactionChart"
                      element={
                        <ProtectedRoute>
                          <TransactionChart />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/PaymentConfirmation"
                      element={
                        <ProtectedRoute>
                          <PaymentConfirmation />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/PaymentSuccesful"
                      element={
                        <ProtectedRoute>
                          <PaymentSuccesful />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/services/bills"
                      element={
                        <ProtectedRoute>
                          <Bills />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/services/meals"
                      element={
                        <ProtectedRoute>
                          <Meals />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/services/meals/coupon/:couponId"
                      element={
                        <ProtectedRoute>
                          <MealCouponDetail />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/services/meals/voucher/:voucherId"
                      element={
                        <ProtectedRoute>
                          <MealVoucherTicket />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/services/meals/vouchers"
                      element={
                        <ProtectedRoute>
                          <MyMealVouchers />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/services/meals/terminal"
                      element={<Navigate to="/merchant/terminal" replace />}
                    />
                    <Route
                      path="/merchant/terminal"
                      element={
                        <MerchantRoute>
                          <MealMerchantTerminal />
                        </MerchantRoute>
                      }
                    />
                    <Route
                      path="/merchant/meals"
                      element={
                        <MerchantRoute>
                          <MealMerchantDashboard />
                        </MerchantRoute>
                      }
                    />

                    <Route
                      path="/referrals"
                      element={
                        <ProtectedRoute>
                          <Referrals />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/withdrawState"
                      element={
                        <ProtectedRoute>
                          <WithdrawalStatePage />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/settings"
                      element={
                        <ProtectedRoute>
                          <Settings />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/settings/DataPreference"
                      element={
                        <ProtectedRoute>
                          <DataPreference />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/dashboard"
                      element={
                        <ProtectedRoute>
                          <Dashboard />
                        </ProtectedRoute>
                      }
                    />

                    <Route
                      path="/wallet"
                      element={
                        <ProtectedRoute>
                          <Wallet />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/Notifications"
                      element={
                        <ProtectedRoute>
                          <NotificationsPage />
                        </ProtectedRoute>
                      }
                    />

                    {/*  <Route path="airtime" element={<Airtime />} /> */}
                    {/* Protected Routes with Dashboard Layout */}
                    {/* Catch-all route */}
                    <Route path="*" element={<NotFound />} />
                        </Routes>
                      </Suspense>
                    </AuthProvider>
              </TooltipProvider>
            </QueryClientProvider>
          </SpinnerProvider>
        </PersistGate>
      </Provider>
    </BrowserRouter>
  </NetworkStatusProvider>
</AppErrorBoundary>
</ThemeProvider>
);

createRoot(document.getElementById("root")).render(<App />);
