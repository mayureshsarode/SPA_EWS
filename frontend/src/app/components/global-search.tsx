import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { motion, AnimatePresence } from "motion/react";
import {
  Search,
  X,
  User,
  GraduationCap,
  BookOpen,
  Users,
  AlertTriangle,
  ChevronRight,
} from "lucide-react";
import { api } from "../lib/api";

interface SearchResult {
  id: string;
  label: string;
  sublabel: string;
  route: string;
  category: "student" | "faculty" | "course" | "department";
}

const categoryConfig = {
  student: { icon: GraduationCap, color: "from-violet-500 to-indigo-500", label: "Student" },
  faculty: { icon: Users, color: "from-blue-500 to-cyan-500", label: "Faculty" },
  course: { icon: BookOpen, color: "from-emerald-500 to-teal-500", label: "Course" },
  department: { icon: AlertTriangle, color: "from-amber-500 to-orange-500", label: "Department" },
};

/** compact shows only an icon, for phones. The keyboard shortcut belongs to the full version. */
export function GlobalSearch({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searched, setSearched] = useState(""); // the query the results belong to
  const [highlighted, setHighlighted] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  // Keyboard shortcut Ctrl+K / Cmd+K
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!compact && (e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [compact]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
    else {
      setQuery("");
      setResults([]);
      setHighlighted(0);
    }
  }, [open]);

  // Waits until typing pauses, and ignores answers to an older query
  useEffect(() => {
    setHighlighted(0);
    setSearched("");
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      api(`/search?q=${encodeURIComponent(query.trim())}`)
        .then((res) => {
          if (!active) return;
          setResults(res.data);
          setSearched(query);
        })
        .catch(console.error);
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const handleSelect = (result: SearchResult) => {
    navigate(result.route);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlighted((h) => Math.min(h + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlighted((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter" && results[highlighted]) {
      handleSelect(results[highlighted]);
    }
  };

  return (
    <>
      {/* Trigger button */}
      <button
        onClick={() => setOpen(true)}
        aria-label="Search"
        className={compact
          ? "p-2.5 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          : "flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-sm text-slate-500 dark:text-slate-400 min-w-[180px]"}
      >
        <Search className={compact ? "w-5 h-5" : "w-4 h-4 flex-shrink-0"} />
        {!compact && <><span className="flex-1 text-left">Search…</span>
        <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium bg-slate-200 dark:bg-slate-700 rounded border border-slate-300 dark:border-slate-600">
          Ctrl K
        </kbd></>}
      </button>

      {/* Drawn on the page itself: inside the blurred header it would only cover the header */}
      {createPortal(<AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[9999] flex items-start justify-center pt-24 px-4">
            {/* Backdrop */}
            <motion.div
              className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />

            {/* Panel */}
            <motion.div
              className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
              initial={{ opacity: 0, scale: 0.96, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              transition={{ duration: 0.15 }}
            >
              {/* Input row */}
              <div className="flex items-center gap-3 px-4 py-4 border-b border-slate-200 dark:border-slate-800">
                <Search className="w-5 h-5 text-slate-400 flex-shrink-0" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Search students, faculty, courses…"
                  className="flex-1 min-w-0 bg-transparent text-slate-900 dark:text-white placeholder-slate-400 text-base outline-none"
                />
                {query && (
                  <button onClick={() => setQuery("")} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                    <X className="w-4 h-4 text-slate-400" />
                  </button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  className="text-xs text-slate-400 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                >
                  Close
                </button>
              </div>

              {/* Results */}
              {results.length > 0 ? (
                <ul className="max-h-80 overflow-y-auto py-2">
                  {results.map((r, i) => {
                    const cfg = categoryConfig[r.category];
                    const Icon = cfg.icon;
                    return (
                      <li key={`${r.category}-${r.id}`}>
                        <button
                          onClick={() => handleSelect(r)}
                          onMouseEnter={() => setHighlighted(i)}
                          className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                            i === highlighted
                              ? "bg-indigo-50 dark:bg-indigo-950/30"
                              : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          }`}
                        >
                          <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${cfg.color} flex items-center justify-center flex-shrink-0`}>
                            <Icon className="w-4 h-4 text-white" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{r.label}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{r.sublabel}</div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 uppercase tracking-wide">
                              {cfg.label}
                            </span>
                            <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : searched ? (
                <div className="py-12 text-center">
                  <User className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">No results for <span className="font-semibold text-slate-700 dark:text-slate-300">"{query}"</span></p>
                </div>
              ) : (
                <div className="py-8 text-center">
                  <p className="text-sm text-slate-400">Type at least 2 letters. You see only the records you have access to.</p>
                  <div className="flex justify-center gap-4 mt-4">
                    {Object.entries(categoryConfig).map(([key, cfg]) => {
                      const Icon = cfg.icon;
                      return (
                        <div key={key} className="flex flex-col items-center gap-1.5">
                          <div className={`shrink-0 w-8 h-8 rounded-lg bg-gradient-to-br ${cfg.color} flex items-center justify-center`}>
                            <Icon className="w-4 h-4 text-white" />
                          </div>
                          <span className="text-[10px] text-slate-400 font-medium">{cfg.label}s</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>, document.body)}
    </>
  );
}
