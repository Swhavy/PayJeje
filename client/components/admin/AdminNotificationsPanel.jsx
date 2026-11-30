import React, { useEffect, useState } from "react";
import {
  Bell,
  BellRing,
  Send,
  Users,
  UserCheck,
  MailCheck,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Info,
  Sparkles,
  ExternalLink,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import useCloudfunc from "@/components/useCloudfunc";
import { useAuth } from "@/components/AuthProvider";
import { requestPushPermissionAndSync } from "@/components/hooks/useFCM";

const TARGET_OPTIONS = [
  { id: "all", label: "All Users", icon: Users, desc: "Broadcast to every registered user" },
  {
    id: "single",
    label: "Specific User",
    icon: UserCheck,
    desc: "Send to one account by email or UID",
  },
  {
    id: "marketing_opted_in",
    label: "Marketing Opt-In",
    icon: MailCheck,
    desc: "Only users opted into promos & updates",
  },
];

const TYPE_OPTIONS = [
  { id: "info", label: "Info", icon: Info },
  { id: "success", label: "Success", icon: CheckCircle2 },
  { id: "alert", label: "Alert", icon: AlertCircle },
  { id: "promo", label: "Promo", icon: Sparkles },
];

const LINK_PRESETS = [
  { value: "/Notifications", label: "Notifications Center" },
  { value: "/dashboard", label: "Dashboard" },
  { value: "/wallet", label: "Wallet & Funding" },
  { value: "/services/bills", label: "Pay Bills" },
  { value: "/services/data", label: "Mobile Data" },
  { value: "/services/airtime", label: "Buy Airtime" },
  { value: "/referrals", label: "Referrals" },
  { value: "/settings", label: "Account Settings" },
];

export default function AdminNotificationsPanel() {
  const { user: authUser } = useAuth();
  const { adminSendNotification, adminGetNotificationHistory } = useCloudfunc();

  const [targetMode, setTargetMode] = useState("all");
  const [targetIdentifier, setTargetIdentifier] = useState("");
  const [type, setType] = useState("info");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [details, setDetails] = useState("");
  const [link, setLink] = useState("/Notifications");
  const [sendPush, setSendPush] = useState(true);

  const [sending, setSending] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushPermission, setPushPermission] = useState(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );
  const [confirmBroadcastOpen, setConfirmBroadcastOpen] = useState(false);

  const [campaigns, setCampaigns] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await adminGetNotificationHistory();
      setCampaigns(Array.isArray(res?.campaigns) ? res.campaigns : []);
    } catch (err) {
      console.warn("Could not load admin notification history:", err?.message || err);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleEnableBrowserPush = async () => {
    if (!authUser?.uid) {
      return toast.error("Please sign in again to register this admin device for push.");
    }
    setEnablingPush(true);
    try {
      const res = await requestPushPermissionAndSync(authUser.uid);
      setPushPermission(res.permission);
      if (res.permission === "granted" && res.token) {
        toast.success("Browser push enabled and FCM device token synced!");
      } else if (res.permission === "denied") {
        toast.error("Push permission is blocked in browser settings. Allow notifications for this site and retry.");
      } else {
        toast.info("Notification permission was not granted.");
      }
    } catch (err) {
      toast.error(err?.message || "Could not enable browser push.");
    } finally {
      setEnablingPush(false);
    }
  };

  const handleSendTestPushToSelf = async () => {
    setTestingPush(true);
    try {
      const res = await adminSendNotification({
        testToSelf: true,
        type: "info",
        title: title.trim() || "PayWaka Admin Push Check",
        message:
          message.trim() ||
          "FCM push delivery and Service Worker routing are verified on your admin device.",
        details: details.trim() || "Admin diagnostic self-test",
        link: link.trim() || "/Notifications",
        sendPush: true,
      });
      if ((res?.pushSuccessCount || 0) > 0) {
        toast.success(`Test push delivered to ${res.pushSuccessCount} registered device(s)!`);
      } else {
        toast.warning(
          "In-app notification sent, but 0 push devices matched. Click 'Enable Browser Push' first.",
        );
      }
      fetchHistory();
    } catch (err) {
      toast.error(err?.message || "Failed to send self-test push.");
    } finally {
      setTestingPush(false);
    }
  };

  const executeDispatch = async () => {
    setSending(true);
    setConfirmBroadcastOpen(false);
    try {
      const res = await adminSendNotification({
        targetMode,
        targetIdentifier: targetMode === "single" ? targetIdentifier.trim() : "",
        type,
        title: title.trim(),
        message: message.trim(),
        details: details.trim(),
        link: link.trim() || "/Notifications",
        sendPush,
      });

      toast.success(
        `Notification dispatched to ${res?.recipientCount || 0} user(s) (${res?.pushSuccessCount || 0} push sent).`,
      );
      setTitle("");
      setMessage("");
      setDetails("");
      if (targetMode === "single") setTargetIdentifier("");
      fetchHistory();
    } catch (err) {
      toast.error(err?.message || "Failed to send notification campaign.");
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return toast.error("Please enter a notification title.");
    if (!message.trim()) return toast.error("Please enter a notification message.");
    if (targetMode === "single" && !targetIdentifier.trim()) {
      return toast.error("Enter a recipient email or UID.");
    }

    if (targetMode === "all" || targetMode === "marketing_opted_in") {
      setConfirmBroadcastOpen(true);
      return;
    }

    executeDispatch();
  };

  return (
    <div className="space-y-6">
      {/* Push Diagnostics & Admin Self-Test Bar */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              pushPermission === "granted"
                ? "bg-brand-tint border-brand-400/35 text-brand-400"
                : pushPermission === "denied"
                  ? "bg-destructive/15 border-destructive/35 text-destructive"
                  : "bg-amber-500/15 border-amber-500/35 text-amber-500 dark:text-amber-300"
            }`}
          >
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-foreground flex flex-wrap items-center gap-2">
              <span>Admin Browser Push Status:</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                  pushPermission === "granted"
                    ? "bg-brand-tint text-brand-400 border-brand-400/30"
                    : pushPermission === "denied"
                      ? "bg-destructive/15 text-destructive border-destructive/30"
                      : "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30"
                }`}
              >
                {pushPermission}
              </span>
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Sync this device&apos;s FCM token or send yourself an instant push test before broadcasting.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleEnableBrowserPush}
            disabled={enablingPush}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-panel hover:bg-muted border border-border text-xs font-semibold text-foreground transition-colors disabled:opacity-50"
          >
            <BellRing className="w-3.5 h-3.5 text-brand-400" />
            <span>
              {enablingPush
                ? "Syncing..."
                : pushPermission === "granted"
                  ? "Refresh Device Token"
                  : "Enable Browser Push"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSendTestPushToSelf}
            disabled={testingPush}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-brand-tint hover:bg-brand-500/20 border border-brand-400/35 text-xs font-bold text-brand-400 transition-colors disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{testingPush ? "Testing..." : "Send Test Push to Me"}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Composer Card */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 rounded-xl border border-border bg-card p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-tint border border-brand-400/30 text-brand-400 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Send Push &amp; In-App Notification
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Deliver real-time alerts straight to user notification centers and devices
                </p>
              </div>
            </div>
          </div>

          {/* Target Audience */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
              Target Audience
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {TARGET_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = targetMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTargetMode(opt.id)}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      active
                        ? "bg-brand-tint border-brand-400/50 text-foreground shadow-xs"
                        : "bg-panel border-border text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? "text-brand-400" : "text-muted-foreground"}`} />
                      <span>{opt.label}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {targetMode === "single" && (
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                Recipient Email or UID
              </label>
              <input
                type="text"
                value={targetIdentifier}
                onChange={(e) => setTargetIdentifier(e.target.value)}
                placeholder="customer@example.com or Firebase UID"
                className="w-full h-11 rounded-xl bg-background border border-border px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-400 focus:border-brand-400"
              />
            </div>
          )}

          {/* Type (Full Width Grid — Zero Squished Pills) */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
              Notification Type
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {TYPE_OPTIONS.map((t) => {
                const Icon = t.icon;
                const active = type === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setType(t.id)}
                    className={`h-10 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                      active
                        ? "bg-brand-tint border-brand-400/50 text-brand-400"
                        : "bg-panel border-border text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Click Destination Route (Full Width — Zero Truncation) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
              Click Destination Route
            </label>
            <select
              value={link}
              onChange={(e) => setLink(e.target.value)}
              className="w-full h-11 rounded-xl bg-background border border-border px-3.5 text-xs sm:text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-brand-400 focus:border-brand-400"
            >
              {LINK_PRESETS.map((preset) => (
                <option key={preset.value} value={preset.value}>
                  {preset.label} ({preset.value})
                </option>
              ))}
            </select>
          </div>

          {/* Title & Body */}
          <div className="space-y-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Title
              </label>
              <span className="text-[10px] font-mono text-muted-foreground">{title.length}/80</span>
            </div>
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Scheduled Maintenance Complete or New Cashback Boost!"
              className="w-full h-11 rounded-xl bg-background border border-border px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-400 focus:border-brand-400"
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Message
              </label>
              <span className="text-[10px] font-mono text-muted-foreground">{message.length}/500</span>
            </div>
            <textarea
              rows={3}
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write clear, helpful message copy for users..."
              className="w-full rounded-xl bg-background border border-border p-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-400 focus:border-brand-400 resize-none"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
              Optional Reference / Highlight Note
            </label>
            <input
              type="text"
              maxLength={300}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Optional sub-line (e.g. Valid through Sunday 11:59 PM)"
              className="w-full h-10 rounded-xl bg-background border border-border px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-400 focus:border-brand-400"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-xs text-foreground">
              <input
                type="checkbox"
                checked={sendPush}
                onChange={(e) => setSendPush(e.target.checked)}
                className="w-4 h-4 rounded accent-brand-500"
              />
              <span>Also send browser/PWA Web Push (FCM)</span>
            </label>

            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-brand-500 hover:brightness-110 text-brand-500-foreground font-bold text-xs sm:text-sm shadow-emerald-glow disabled:opacity-50 transition-all"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? "Dispatching..." : "Send Notification"}</span>
            </button>
          </div>
        </form>

        {/* Live Preview + Recent Campaigns */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-border bg-card p-5 space-y-3 shadow-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
              Live User Bell Preview
            </span>
            <div className="rounded-xl bg-panel border border-brand-400/25 p-4 flex gap-3">
              <div className="w-8 h-8 rounded-xl bg-brand-tint border border-brand-400/30 flex items-center justify-center text-brand-400 shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-foreground truncate">
                    {title || "Your Notification Title"}
                  </p>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-brand-tint text-brand-400 border border-brand-400/25 shrink-0">
                    Admin
                  </span>
                </div>
                <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                  {message || "Your message copy will appear here inside the customer bell dropdown and Notifications screen."}
                </p>
                {details && (
                  <p className="text-[11px] font-mono text-muted-foreground truncate">{details}</p>
                )}
                <div className="flex items-center gap-2 text-[10px] text-muted-foreground pt-1">
                  <span>Just now</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 text-brand-400 font-medium truncate">
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    {link}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Recent Admin Dispatches
              </span>
              <button
                type="button"
                onClick={fetchHistory}
                className="p-1.5 rounded-lg bg-panel border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                title="Refresh history"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? "animate-spin text-brand-400" : ""}`} />
              </button>
            </div>

            {loadingHistory ? (
              <p className="text-xs text-muted-foreground py-6 text-center">Loading campaigns...</p>
            ) : campaigns.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No admin notification campaigns sent yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {campaigns.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl bg-panel border border-border p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-foreground truncate">{c.title}</p>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-brand-tint text-brand-400 border border-brand-400/25 shrink-0">
                        {c.recipientCount || 0} users
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground line-clamp-2">{c.message}</p>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1">
                      <span className="uppercase">{c.targetMode}</span>
                      <span>
                        {c.pushSuccessCount || 0} push •{" "}
                        {c.createdAt ? new Date(c.createdAt).toLocaleString() : "Recently"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Broadcast Confirmation Modal */}
      {confirmBroadcastOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-card border border-brand-400/35 rounded-2xl p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-foreground">Confirm Broadcast Notification</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              You are about to send{" "}
              <span className="text-foreground font-semibold">&ldquo;{title}&rdquo;</span> to{" "}
              <span className="text-brand-400 font-semibold">
                {targetMode === "all" ? "all registered users" : "marketing opt-in users"}
              </span>
              {sendPush ? " with Web Push notifications enabled." : "."}
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmBroadcastOpen(false)}
                className="flex-1 py-2 rounded-xl bg-panel hover:bg-muted border border-border text-xs font-bold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeDispatch}
                className="flex-1 py-2 rounded-xl bg-brand-500 hover:brightness-110 text-brand-500-foreground text-xs font-extrabold shadow-emerald-glow"
              >
                Send Broadcast
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
