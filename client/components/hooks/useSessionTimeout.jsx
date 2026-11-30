import { useEffect, useRef, useCallback } from "react";
import { signOut } from "firebase/auth";
import { toast } from "sonner";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { auth } from "../../firebaseConfig";
import { clearState } from "../../Features/userSlice";

const useSessionTimeout = (timeoutMinutes = null) => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const timerRef = useRef(null);

  const numericMinutes = Number(timeoutMinutes);
  const isDisabled =
    timeoutMinutes === null ||
    timeoutMinutes === undefined ||
    timeoutMinutes === "never" ||
    !Number.isFinite(numericMinutes) ||
    numericMinutes <= 0;

  const signOutUser = useCallback(() => {
    signOut(auth).then(() => {
      dispatch(clearState({}));
      navigate("/auth/login");
    });
  }, [dispatch, navigate]);

  const resetTimer = useCallback(() => {
    clearTimeout(timerRef.current);
    if (isDisabled) return;
    timerRef.current = setTimeout(() => {
      toast.warning("Session expired due to inactivity. Please sign in again.");
      signOutUser();
    }, numericMinutes * 60 * 1000);
  }, [isDisabled, numericMinutes, signOutUser]);

  useEffect(() => {
    if (isDisabled) {
      clearTimeout(timerRef.current);
      return;
    }

    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timerRef.current);
      events.forEach((e) => window.removeEventListener(e, resetTimer));
    };
  }, [isDisabled, resetTimer]);
};

export default useSessionTimeout;