import { type ReactNode } from "react";
import { Link } from "react-router";
import {
  BarChart3,
  BookOpen,
  Home,
  LogOut,
  MessageSquare,
  Users,
  FileBarChart,
} from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import { NotificationBell } from "./notification-bell";
import { useAuth } from "../contexts/auth-context";
import { useNavigate } from "react-router";

const navItems: { icon: typeof Home; label: string; short?: string; path: string }[] = [
  { icon: Home, label: "Dashboard", short: "Home", path: "/student" },
  { icon: BookOpen, label: "Subjects", path: "/student/subjects" },
  { icon: Users, label: "Course Faculty", short: "Teachers", path: "/student/faculty" },
  { icon: MessageSquare, label: "Mentor Chat", short: "Chat", path: "/student/messages" },
  { icon: FileBarChart, label: "Assessments", short: "Tests", path: "/student/documents" },
];

export function StudentLayout({ children, activeItem }: { children: ReactNode; activeItem: string }) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 transition-colors duration-300">
      {/* Header */}
      <header className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-200 dark:border-slate-800 sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <div className="shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <BarChart3 className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-bold text-slate-900 dark:text-white">SPA-EWS</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Student Portal</div>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            {/* Tab Nav */}
            <nav className="hidden md:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1">
              {navItems.map((item, i) => {
                const Icon = item.icon;
                const isActive = item.label === activeItem;
                return (
                  <Link
                    key={i}
                    to={item.path}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                      isActive
                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <NotificationBell />
            <ThemeToggle />
            <button
              onClick={handleLogout}
              aria-label="Logout"
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
        {/* Mobile nav */}
        <div className="md:hidden px-4 pb-3">
          <nav className="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1">
            {navItems.map((item, i) => {
              const Icon = item.icon;
              const isActive = item.label === activeItem;
              return (
                <Link
                  key={i}
                  to={item.path}
                  className={`flex flex-col items-center gap-1 px-0.5 py-2 rounded-lg text-[11px] leading-tight text-center font-medium transition-all duration-200 ${
                    isActive
                      ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.short ?? item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
