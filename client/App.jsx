import "./global.css";

import { Toaster } from "@/components/ui/toaster";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import { Provider } from "react-redux";
import store, { persistor } from "@/Features/store.js";
import { PersistGate } from "redux-persist/integration/react";
import AccountDetailsCard from "@/components/AccountDetailsCard.jsx";
import BillHistory from "@/pages/BillHistory.jsx";
import TransactionChart from "@/components/HistoryChart.jsx";
import NotificationsPage from "@/components/NotificationPage.jsx";
import ProposalDocument from "@/pages/pitch.jsx";
import PaymentSuccessAnimation from "@/pages/animate.jsx";

// Components
import { AuthProvider } from "@/components/AuthProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import { NetworkStatusProvider } from "@/components/NetworkStatusProvider";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import ProtectedRoute from "@/components/ProtectedRoute";
import DashboardLayout from "@/components/DashboardLayout";
import SpinnerProvider from "@/components/SpinnerProvider";
import PaywakaLoader from "@/components/ui/PaywakaLoader";
import { FEATURES } from "@/lib/featureFlags";
import Transactions from "@/components/Transactions";
import useTransactionFetch from "@/components/useTransactionFetch";

// Pages
import HomePage from "./pages/Index";
import NotFound from "./pages/NotFound";
import Login from "./pages/auth/Login";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetPassword from "./pages/auth/ResetPassword";
import SignupFlow from "./pages/auth/pegister";
import LegalPage from "./pages/LegalPage";
import Dashboard from "./pages/Dashboard";
import PaymentConfirmation from "./pages/PaymentConfirmation";
import Wallet from "./pages/Wallet";
import BankCombobox from "./pages/wall";
import WithdrawalStatePage from "./pages/WithdrawalStatePage";
import Earn from "./pages/Earn";
import Referrals from "./pages/Referrals";
import Settings from "./pages/Settings";
import DataPreference from "@/pages/DataPreference";
import PaymentSuccesful from "@/pages/PaymentSuccesful";
import FeedbackAlert from "@/components/Alert";
import Receipts from "@/pages/Receipts";

// Service Pages
import Airtime from "./pages/services/Airtime";
import DataPlans from "./pages/services/DataPlans";
import GiftCards from "./pages/services/GiftCards";
import Bills from "./pages/services/Bills";
import Meals from "./pages/services/Meals";
import MealCouponDetail from "./pages/services/MealCouponDetail";
import MealVoucherTicket from "./pages/services/MealVoucherTicket";
import MyMealVouchers from "./pages/services/MyMealVouchers";
import MealMerchantTerminal from "./pages/services/MealMerchantTerminal";
import MealMerchantDashboard from "./pages/services/MealMerchantDashboard";
import MerchantLogin from "./pages/auth/MerchantLogin";
import AdminMerchantProvisioning from "./pages/admin/AdminMerchantProvisioning";
import MerchantRoute from "./components/MerchantRoute";
import AdminRoute from "./components/AdminRoute";
import AdminDataPricing from "./pages/admin/AdminDataPricing";
import AdminDashboard from "./pages/admin/AdminDashboard";
import PadiDisputes from "./pages/PadiDisputes";
import AdminDisputes from "./pages/admin/AdminDisputes";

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
                    <Route path="/terms" element={<LegalPage initialTab="terms" />} />
                    <Route path="/privacy" element={<LegalPage initialTab="privacy" />} />
                    <Route path="pitch" element={<ProposalDocument />} />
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
                      element={
                        <ProtectedRoute>
                          <Receipts />
                        </ProtectedRoute>
                      }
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
