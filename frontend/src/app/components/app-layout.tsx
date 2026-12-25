import { Suspense, useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { BarChart3, LogOut, Menu, X } from "lucide-react";
import { useAuth } from "../contexts/auth-context";
import { accessOf, homeFor, isStudent, menuFor, roleName } from "../lib/access";
import { GlobalSearch } from "./global-search";
import { cx, Loading } from "./kit";
import { NotificationBell } from "./notification-bell";
import { ThemeToggle } from "./theme-toggle";

/** The frame around every page after signing in: the menu for this person's role, search and messages. */
export function AppLayout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const access = accessOf(user);
  const student = isStudent(access);
  const groups = menuFor(access);
  const items = groups.flatMap((g) => g.items);

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  const signOut = async () => {
    await logout();
    navigate("/login");
  };

  const linkClass = (path: string) =>
    cx(
      "flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium",
      pathname === path
        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800",
    );

  const menu = (
    <>
      <div className="h-16 shrink-0 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
        <Link to={homeFor(access)} className="flex items-center gap-2.5 font-bold text-slate-900 dark:text-white">
          <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center"><BarChart3 className="w-4 h-4" /></span>
          SPA-EWS
        </Link>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="md:hidden p-2 -mr-2 rounded-lg text-slate-500"><X className="w-5 h-5" /></button>
      </div>
      <nav className="flex-1 min-h-0 overflow-y-auto p-3 space-y-5">
        {groups.map((g) => (
          <div key={g.title}>
            {g.title && <p className="px-3 mb-1 text-xs font-medium text-slate-400 dark:text-slate-500">{g.title}</p>}
            {g.items.map((item) => (
              <Link key={item.path} to={item.path} aria-current={pathname === item.path ? "page" : undefined} className={linkClass(item.path)}>
                <item.icon className="w-4 h-4 shrink-0" /> {item.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="p-3 border-t border-slate-200 dark:border-slate-800">
        <div className="px-3 py-2">
          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{user?.name}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {roleName(access)}{access.staffRole !== "SUPER_ADMIN" && user?.department ? `, ${user.department.code}` : ""}
          </p>
        </div>
        <button type="button" onClick={signOut} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
          <LogOut className="w-4 h-4" /> Log out
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 md:flex">
      <aside className="hidden md:flex md:flex-col w-60 shrink-0 sticky top-0 h-screen bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">{menu}</aside>
      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-slate-900/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 flex flex-col bg-white dark:bg-slate-900 shadow-xl">{menu}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-40 h-16 px-4 sm:px-6 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" className="md:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-400"><Menu className="w-5 h-5" /></button>
          <div className="hidden md:block"><GlobalSearch /></div>
          <div className="flex items-center gap-1">
            <div className="md:hidden"><GlobalSearch compact /></div>
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>
        <main className={cx("p-4 sm:p-6", student && "max-md:pb-24")}><Suspense fallback={<Loading />}><Outlet /></Suspense></main>
      </div>

      {/* Students mostly use a phone, so their five pages are always one tap away */}
      {student && (
        <nav className="md:hidden fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
          {items.map((item) => (
            <Link key={item.path} to={item.path} className={cx("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", pathname === item.path ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500 dark:text-slate-400")}>
              <item.icon className="w-5 h-5" /> {item.short ?? item.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
