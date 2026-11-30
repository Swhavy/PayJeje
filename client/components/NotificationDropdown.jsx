import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Button } from "./ui/button";
import {
  Bell,
  X,
  Check,
  AlertCircle,
  CheckCircle2,
  Info,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useNotifications } from "@/components/hooks/useNotifications";

function getNotificationIcon(type, category) {
  if (category === "security") return ShieldAlert;
  if (type === "promo" || category === "promo") return Sparkles;
  switch (type) {
    case "success":
      return CheckCircle2;
    case "alert":
      return AlertCircle;
    default:
      return Info;
  }
}

export default function NotificationDropdown() {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false,
  );
  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    dismissNotification,
  } = useNotifications(15);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!isOpen || !isMobileViewport) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isMobileViewport]);

  const getIconColor = (type) => {
    switch (type) {
      case "success":
        return "text-brand-400";
      case "alert":
        return "text-warning";
      case "promo":
        return "text-brand-400";
      default:
        return "text-muted-foreground";
    }
  };

  const handleNotificationClick = (notification) => {
    if (!notification.read) {
      markAsRead(notification.id);
    }
    if (notification.link) {
      setIsOpen(false);
      navigate(notification.link);
    }
  };

  const panelBody = (
    <>
      <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2">
        <h2 className="text-card-title text-foreground">Notifications</h2>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              className="text-caption text-brand-400 hover:underline font-semibold min-h-9 px-1.5"
            >
              Mark all read
            </button>
          )}
          {isMobileViewport && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close notifications"
              className="inline-flex h-8 w-8 items-center justify-center rounded-panel text-muted-foreground hover:text-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="max-h-[60dvh] sm:max-h-80 overflow-y-auto divide-y divide-border">
        {notifications.length === 0 ? (
          <div className="p-8 text-center">
            <Bell className="h-10 w-10 mx-auto text-muted-foreground mb-2 opacity-60" />
            <p className="text-muted-foreground text-sm">
              You&apos;re all caught up!
            </p>
          </div>
        ) : (
          notifications.map((notification) => {
            const Icon = getNotificationIcon(notification.type, notification.category);
            return (
              <div
                key={notification.id}
                className={cn(
                  "px-4 py-3 transition-colors hover:bg-muted/50 cursor-pointer",
                  !notification.read && "bg-brand-tint/40",
                )}
                onClick={() => handleNotificationClick(notification)}
              >
                <div className="flex gap-3">
                  <div className={cn("shrink-0 mt-0.5", getIconColor(notification.type))}>
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {notification.title}
                          </p>
                          {notification.source === "admin" && (
                            <span className="px-1.5 py-0.5 rounded-pill text-[9px] font-bold uppercase tracking-wider bg-brand-tint text-brand-400 border border-brand-400/25 shrink-0">
                              Admin
                            </span>
                          )}
                        </div>
                        <p className="text-caption text-muted-foreground mt-0.5 line-clamp-2">
                          {notification.message}
                        </p>
                        {notification.details && (
                          <p className="pw-num text-[11px] text-foreground/80 mt-0.5 truncate">
                            {notification.details}
                          </p>
                        )}
                        <p className="text-[11px] text-muted-foreground mt-1">
                          {notification.timestamp}
                        </p>
                      </div>

                      {!notification.read && (
                        <span className="h-2 w-2 rounded-pill bg-brand-400 shrink-0 mt-1.5" />
                      )}
                    </div>

                    <div className="flex gap-2 mt-2">
                      {!notification.read && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markAsRead(notification.id);
                          }}
                          className="pw-chip-brand py-1 px-2.5"
                        >
                          <Check className="h-3 w-3" />
                          <span>Read</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          dismissNotification(notification.id);
                        }}
                        className="pw-chip py-1 px-2.5 hover:bg-muted"
                      >
                        <X className="h-3 w-3" />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-border px-4 py-2 text-center">
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            navigate("/Notifications");
          }}
          className="text-sm text-brand-400 hover:underline font-semibold min-h-11 px-3"
        >
          View all notifications
        </button>
      </div>
    </>
  );

  const bellTriggerButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Notifications"
      aria-expanded={isOpen}
      onClick={isMobileViewport ? () => setIsOpen((prev) => !prev) : undefined}
      className="relative text-muted-foreground hover:text-foreground hover:bg-muted rounded-panel"
    >
      <Bell className="h-5 w-5" />
      {unreadCount > 0 && (
        <span className="absolute top-1.5 right-1.5 bg-destructive text-destructive-foreground text-[10px] rounded-pill h-4 min-w-4 px-1 flex items-center justify-center font-bold">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </Button>
  );

  // Mobile (< 640px): cleanly center the notification sheet horizontally in the viewport
  if (isMobileViewport) {
    return (
      <>
        {bellTriggerButton}
        {isOpen &&
          typeof document !== "undefined" &&
          createPortal(
            <>
              <div
                className="fixed inset-0 z-[110] bg-black/55 backdrop-blur-[2px]"
                onClick={() => setIsOpen(false)}
              />
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Notifications"
                className="fixed left-1/2 -translate-x-1/2 top-16 w-[calc(100vw-24px)] max-w-sm z-[120] p-0 bg-card border border-border rounded-card shadow-2xl overflow-hidden"
              >
                {panelBody}
              </div>
            </>,
            document.body,
          )}
      </>
    );
  }

  return (
    <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuTrigger asChild>{bellTriggerButton}</DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        collisionPadding={16}
        className="w-[min(23rem,calc(100vw-2rem))] p-0 bg-card border-border rounded-card shadow-card"
      >
        {panelBody}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
