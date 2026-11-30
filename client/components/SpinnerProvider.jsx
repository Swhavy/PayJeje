import { createContext, useContext, useState } from "react";
import FeedbackAlert from "@/components/Alert";
import PaywakaLoader from "@/components/ui/PaywakaLoader";

const SpinnerContext = createContext();

const SpinnerProvider = ({ children }) => {
  const [appContext, setAppContext] = useState({
    spinner: false,
  });
  const [alertMsg, setAlertMsg] = useState({
    open: false,
    status: false,
    msg: null,
    statusMsg: null,
  });
  return (
    <SpinnerContext.Provider
      value={{ appContext, setAppContext, alertMsg, setAlertMsg }}
    >
      {children}
      {appContext.spinner && (
        <PaywakaLoader
          variant="overlay"
          label={typeof appContext.spinner === "string" ? appContext.spinner : ""}
        />
      )}
      {alertMsg.open && (
        <FeedbackAlert
          isOpen={alertMsg.open}
          isClose={() =>
            setAlertMsg((prev) => ({ ...prev, open: !alertMsg.open }))
          }
          message={{
            status: alertMsg.status,
            statusMsg: alertMsg.statusMsg,
            message: alertMsg.msg,
          }}
        />
      )}
    </SpinnerContext.Provider>
  );
}

export default SpinnerProvider
export const useSpinner = () => useContext(SpinnerContext)
