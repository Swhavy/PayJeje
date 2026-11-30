import { useState, useMemo, useEffect, useCallback } from "react";
import { Check, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { useSelector } from "react-redux";
import {
  doc,
  query,
  where,
  getDoc,
  collection,
  onSnapshot,
} from "firebase/firestore";
import { db, functions } from "../firebaseConfig";
import { httpsCallable } from "firebase/functions";
import { useSpinner } from "./SpinnerProvider";
import ModalPortal from "@/components/ui/ModalPortal";
import { ReceiptStrip } from "@/components/receipts/ReceiptParts";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const WEEK_DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function parseServerDateParts(data) {
  if (!data) return null;
  if (Number.isInteger(data.year) && Number.isInteger(data.month) && Number.isInteger(data.day)) {
    return {
      dateKey: data.serverDate,
      year: data.year,
      month: data.month, // 1-12
      day: data.day,
    };
  }
  const match = String(data.serverDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return {
    dateKey: `${match[1]}-${match[2]}-${match[3]}`,
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export default function CheckInCalendar({ isOpen = true, onClose }) {
  const { appContext, setAppContext } = useSpinner();
  const [checkedInDates, setCheckedInDates] = useState(new Set([]));
  const UID = useSelector((state) => state.user.user);
  const [serverTime, setServerTime] = useState(null);
  const [timeLoading, setTimeLoading] = useState(true);
  const [timeError, setTimeError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [streakCount, setStreakCount] = useState(0);
  const [milestoneAwarded, setMilestoneAwarded] = useState(false);

  const fetchServerDate = useCallback(async () => {
    setTimeLoading(true);
    setTimeError("");
    try {
      const getServerTime = httpsCallable(functions, "getServerTime");
      const result = await getServerTime();
      const parsed = parseServerDateParts(result?.data);
      if (!parsed) {
        throw new Error("Invalid server time response.");
      }
      setServerTime(parsed);
      setAppContext((prev) => ({ ...prev, spinner: false }));
    } catch (error) {
      console.error("Error fetching server time:", error);
      setServerTime(null);
      setTimeError("Unable to verify server time. Please check your connection and retry.");
    } finally {
      setTimeLoading(false);
    }
  }, [setAppContext]);

  useEffect(() => {
    if (isOpen) {
      fetchServerDate();
    }
  }, [isOpen, fetchServerDate]);

  useEffect(() => {
    if (!UID?.uid || !serverTime) return;

    const checkinRef = collection(db, "users", UID.uid, "points");
    const userDoc = doc(db, "users", UID.uid);

    const q = query(
      checkinRef,
      where("type", "==", "checkin"),
      where("month", "==", serverTime.month),
      where("year", "==", serverTime.year),
    );

    const updateStreak = async () => {
      try {
        const userSnap = await getDoc(userDoc);
        if (userSnap.exists()) {
          const userData = userSnap.data() || {};
          setStreakCount(Number(userData?.streak || 0));
          setMilestoneAwarded(Boolean(userData?.streak20MilestoneAwarded));
        }
      } catch (e) {
        console.error("Error updating streak:", e);
      }
    };
    updateStreak();

    const subscribe = onSnapshot(
      q,
      (snapshot) => {
        const days = snapshot.docs.map((d) => Number(d.data().day)).filter(Boolean);
        setCheckedInDates(new Set(days));
        updateStreak();
      },
      (err) => {
        console.error("Error fetching check-ins:", err);
      },
    );
    return () => {
      subscribe();
    };
  }, [UID?.uid, serverTime]);

  const checkin = httpsCallable(functions, "checkin");

  const currentMonthZeroIndexed = serverTime ? serverTime.month - 1 : 0;
  const currentYear = serverTime ? serverTime.year : 2026;
  const currentDay = serverTime ? serverTime.day : 0;

  const daysInMonth = serverTime
    ? new Date(Date.UTC(currentYear, currentMonthZeroIndexed + 1, 0)).getUTCDate()
    : 0;
  const firstDayOfMonth = serverTime
    ? new Date(Date.UTC(currentYear, currentMonthZeroIndexed, 1)).getUTCDay()
    : 0;

  const calendarDays = useMemo(() => {
    if (!serverTime) return [];
    const days = [];
    for (let i = 0; i < firstDayOfMonth; i++) {
      days.push({
        date: 0,
        isCheckedIn: false,
        isMissed: false,
        isToday: false,
        isFuture: false,
      });
    }
    for (let i = 1; i <= daysInMonth; i++) {
      const isToday = i === currentDay;
      const isFuture = i > currentDay;
      const isCheckedIn = checkedInDates.has(i) && !isFuture;
      const isMissed = !isCheckedIn && i < currentDay;
      days.push({
        date: i,
        isCheckedIn,
        isMissed,
        isToday,
        isFuture,
      });
    }
    return days;
  }, [serverTime, checkedInDates, currentDay, daysInMonth, firstDayOfMonth]);

  const monthName = serverTime
    ? `${MONTH_NAMES[currentMonthZeroIndexed]} ${currentYear}`
    : "Daily Check-In";

  const handleDayClick = async (date) => {
    if (!serverTime || isSubmitting || date !== currentDay || checkedInDates.has(date)) {
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await checkin({});
      const data = res?.data || {};
      const pts = Number(data.pointsAwarded || 3);
      const milestone = Number(data.milestoneBonus || 0);
      setCheckedInDates((prev) => new Set([...prev, date]));
      if (Number.isFinite(data.streak)) {
        setStreakCount(data.streak);
      }
      if (milestone > 0) {
        setMilestoneAwarded(true);
        toast.success(`20-day streak milestone! +${pts} points credited!`);
      } else {
        toast.success(`Checked in! +${pts} points credited.`);
      }
    } catch (err) {
      const msg = String(err?.message || "");
      if (err?.code === "functions/already-exists" || msg.toLowerCase().includes("already checked in")) {
        setCheckedInDates((prev) => new Set([...prev, date]));
        toast.info("Already checked in today.");
      } else {
        toast.error("Unable to complete check-in. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalPortal
      isOpen={Boolean(isOpen)}
      onClose={onClose}
      noPadding
      maxWidthClass="max-w-md"
      ariaLabel="Daily Check-In Calendar"
    >
      <ReceiptStrip />

      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-border flex items-start justify-between gap-3">
        <div className="space-y-3">
          <h2 className="text-section-title text-foreground">{monthName}</h2>
          <div className="flex gap-6">
            <div>
              <span className="pw-label block">STREAK</span>
              <p className="pw-num text-2xl font-black text-brand-400">
                {streakCount} {streakCount === 1 ? "day" : "days"}
              </p>
            </div>
            <div>
              <span className="pw-label block">THIS MONTH</span>
              <p className="pw-num text-2xl font-black text-foreground">
                {checkedInDates.size}
              </p>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-400 bg-brand-tint px-2.5 py-1 rounded-pill">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {milestoneAwarded
                ? "+3 pts/day · 20-day 200-pt milestone unlocked"
                : `+3 pts/day · +200 pts one-time at 20-day streak (${Math.min(streakCount, 20)}/20)`}
            </span>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close check-in calendar"
            className="pw-tap pw-pressable inline-flex items-center justify-center rounded-panel hover:bg-muted text-muted-foreground hover:text-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Calendar */}
      <div className="p-4 sm:p-5 space-y-2">
        {timeLoading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
            <span>Verifying server date...</span>
          </div>
        ) : timeError || !serverTime ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-sm text-destructive">{timeError}</p>
            <button
              type="button"
              onClick={fetchServerDate}
              className="pw-pressable inline-flex items-center gap-2 px-4 py-2 rounded-panel bg-brand-500 text-brand-foreground text-xs font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEK_DAYS.map((day, idx) => (
                <div
                  key={idx}
                  className="text-center text-caption font-bold text-brand-400 h-8 flex items-center justify-center"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarDays.map((day, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => handleDayClick(day.date)}
                  disabled={
                    day.date === 0 ||
                    !day.isToday ||
                    day.isCheckedIn ||
                    isSubmitting
                  }
                  className={cn(
                    "aspect-square min-h-10 rounded-panel pw-num text-xs sm:text-sm font-bold flex items-center justify-center transition-colors",
                    day.date === 0
                      ? "cursor-default border-transparent"
                      : day.isFuture
                        ? "cursor-not-allowed bg-panel/50 border border-border/50 text-muted-foreground/40"
                        : day.isToday && !day.isCheckedIn
                          ? "pw-pressable cursor-pointer border bg-brand-tint border-2 border-brand-500 text-foreground"
                          : "cursor-default border",
                    day.date !== 0 &&
                      day.isCheckedIn &&
                      "bg-brand-500 border-brand-500 text-brand-foreground",
                    day.date !== 0 &&
                      !day.isCheckedIn &&
                      day.isMissed &&
                      "bg-destructive/10 border-destructive/25 text-destructive/70",
                  )}
                >
                  {day.date !== 0 &&
                    (day.isCheckedIn ? (
                      <Check className="w-4 h-4" />
                    ) : day.isMissed ? (
                      <span aria-label="Missed">✕</span>
                    ) : (
                      <span>{day.date}</span>
                    ))}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </ModalPortal>
  );
}
