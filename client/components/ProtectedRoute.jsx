import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthProvider";
import { useSelector } from "react-redux";
import PaywakaLoader from "@/components/ui/PaywakaLoader";

const ProtectedRoute = ({ children }) => {
  const { user, authReady, twoFactorEnabled, twoFactorVerified } = useAuth();
  const uid = useSelector((state) => state.user.user.uid);
  const isDev = import.meta.env.DEV;

  // Wait for Firebase Auth to restore persistent IndexedDB / session credentials
  // before deciding whether to redirect to login.
  if (!authReady && !isDev) {
    return <PaywakaLoader variant="overlay" label="Restoring session..." />;
  }

  if (user && twoFactorEnabled && !twoFactorVerified) {
    return <Navigate to="/auth/login?mfa=1" replace />;
  }

  return user || uid || isDev ? children : <Navigate to="/auth/login" replace />;
};

export default ProtectedRoute;
