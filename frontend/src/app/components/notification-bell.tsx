import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router";
import { motion, AnimatePresence } from "motion/react";
import { Bell, X, AlertTriangle, Info, CheckCircle, Target } from "lucide-react";
import { api } from "../lib/api";

interface Notification {
  id: string;
  type: "warning" | "info" | "success" | "critical";
  title: string;
  message: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const REFRESH_MS = 60000;

function timeAgo(value: string) {
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(value).toLocaleDateString();
}

const typeConfig = {
  warning: { icon: AlertTriangle, gradient: "from-amber-500 to-orange-500", bg: "bg-amber-50 dark:bg-amber-950/20" },
  info: { icon: Info, gradient: "from-blue-500 to-cyan-500", bg: "bg-blue-50 dark:bg-blue-950/20" },
  success: { icon: CheckCircle, gradient: "from-emerald-500 to-teal-500", bg: "bg-emerald-50 dark:bg-emerald-950/20" },
  critical: { icon: Target, gradient: "from-rose-500 to-red-500", bg: "bg-rose-50 dark:bg-rose-950/20" },
};

export function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  const load = () =>
    api("/notifications")
      .then((res) => {
        setNotifications(res.data.items);
        setUnreadCount(res.data.unread);
      })
      .catch(console.error);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const markRead = (id?: string) =>
    api(id ? `/notifications/${id}/read` : "/notifications/read", { method: "PUT" }).then(load).catch(console.error);

  const handleClick = (n: Notification) => {
    if (!n.readAt) markRead(n.id);
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => {
          if (!open) load();
          setOpen(!open);
        }}
        aria-label={`Notifications, ${unreadCount} unread`}
        className="relative p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <Bell className="w-5 h-5 text-slate-600 dark:text-slate-400" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 w-5 h-5 bg-gradient-to-r from-rose-500 to-red-500 rounded-full text-white text-[10px] font-bold flex items-center justify-center shadow-lg shadow-rose-500/30">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="absolute right-0 top-full mt-2 w-96 max-sm:fixed max-sm:inset-x-4 max-sm:top-16 max-sm:w-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden z-50"
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.2 }}
          >
            {/* Header */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 dark:text-white">Notifications</h3>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    onClick={() => markRead()}
                    className="text-xs text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
                  >
                    Mark all read
                  </button>
                )}
                <button onClick={() => setOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="w-4 h-4 text-slate-400" />
                </button>
              </div>
            </div>

            {/* Notifications */}
            <div className="max-h-80 overflow-y-auto">
              {notifications.length === 0 && (
                <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Nothing new</p>
              )}
              {notifications.map((notification) => {
                const config = typeConfig[notification.type];
                const Icon = config.icon;
                return (
                  <button
                    key={notification.id}
                    onClick={() => handleClick(notification)}
                    className={`w-full p-4 border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left ${
                      !notification.readAt ? config.bg : ""
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${config.gradient} flex items-center justify-center flex-shrink-0`}>
                        <Icon className="w-4 h-4 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white">{notification.title}</span>
                          {!notification.readAt && <span className="w-2 h-2 rounded-full bg-indigo-600 flex-shrink-0" />}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{notification.message}</p>
                        <span className="text-xs text-slate-400 dark:text-slate-500 mt-1 block">{timeAgo(notification.createdAt)}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
