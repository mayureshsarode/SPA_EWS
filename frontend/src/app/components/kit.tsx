import { useCallback, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link } from "react-router";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { Modal } from "./modal";

// The building blocks of every page. A page uses these instead of its own colours and sizes.

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const MUTED = "text-sm text-slate-500 dark:text-slate-400";

// ─── Page and card ───────────────────────────────────────────

export function Page({ title, hint, actions, children }: { title: string; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | SPA-EWS`;
  }, [title]);
  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{title}</h1>
          {hint && <p className={`mt-1 ${MUTED}`}>{hint}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

/** flush = the content, for example a table, reaches the edges. */
export function Card({ title, hint, actions, flush, children }: {
  title?: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  flush?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="min-w-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
      {(title || actions) && (
        <div className={cx("flex flex-wrap items-start justify-between gap-3 px-5 pt-5", flush && "pb-4")}>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
            {hint && <p className={`mt-0.5 ${MUTED}`}>{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children != null && <div className={flush ? "" : "p-5"}>{children}</div>}
    </section>
  );
}

// ─── Buttons ─────────────────────────────────────────────────

const BUTTONS = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-700",
  secondary: "bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800",
  danger: "bg-rose-600 text-white hover:bg-rose-700",
  quiet: "text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800",
};
export type ButtonKind = keyof typeof BUTTONS;

export const buttonClass = (kind: ButtonKind = "secondary", small = false) =>
  cx(
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none",
    small ? "px-3 py-1.5 text-sm" : "px-4 py-2 text-sm",
    BUTTONS[kind],
  );

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  kind?: ButtonKind;
  small?: boolean;
  busy?: boolean;
}

export function Button({ kind, small, busy, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || busy} className={cx(buttonClass(kind, small), className)} {...rest}>
      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function LinkButton({ to, kind, small, children }: { to: string; kind?: ButtonKind; small?: boolean; children: ReactNode }) {
  return <Link to={to} className={buttonClass(kind, small)}>{children}</Link>;
}

/** Asks before it acts. onYes returns false to keep the question open. */
export function ConfirmButton({ title, text, yes, onYes, kind, small, danger, disabled, label, children }: {
  title: string;
  text: ReactNode;
  yes: string;
  onYes: () => Promise<unknown>;
  kind?: ButtonKind;
  small?: boolean;
  danger?: boolean;
  disabled?: boolean;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    const result = await onYes();
    setBusy(false);
    if (result !== false) setOpen(false);
  };
  return (
    <>
      <Button kind={kind} small={small} disabled={disabled} aria-label={label} onClick={() => setOpen(true)}>{children}</Button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          <div className="text-sm text-slate-600 dark:text-slate-300 whitespace-normal text-left">{text}</div>
          <FormActions>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button kind={danger ? "danger" : "primary"} busy={busy} onClick={confirm}>{yes}</Button>
          </FormActions>
        </Modal>
      )}
    </>
  );
}

// ─── Forms ───────────────────────────────────────────────────

const FIELD =
  "w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60";

export function Field({ label, hint, wide, children }: { label: string; hint?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <label className={cx("block min-w-0", wide && "sm:col-span-2")}>
      <span className="block mb-1 text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
      {children}
      {hint && <span className="block mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  );
}

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input className={cx(FIELD, className)} {...rest} />;
export const TextArea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} className={cx(FIELD, className)} {...rest} />;
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cx(FIELD, className)} {...rest} />;

export const FormGrid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>;
export const FormActions = ({ children }: { children: ReactNode }) => <div className="mt-6 flex flex-wrap justify-end gap-2">{children}</div>;

export function SearchBox({ value, onChange, placeholder = "Search" }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <div className="relative w-full sm:w-64">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={`${FIELD} pl-9`} />
    </div>
  );
}

/** One row of filters above a table. */
export const Filters = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-3">{children}</div>;

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={t.id === value}
          onClick={() => onChange(t.id)}
          className={cx(
            "px-3 py-2.5 -mb-px text-sm font-medium border-b-2",
            t.id === value
              ? "border-indigo-600 text-indigo-600 dark:text-indigo-400"
              : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white",
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 text-slate-400">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ─── Tables ──────────────────────────────────────────────────

export interface Column<T> {
  title: string; // empty for a column of buttons
  cell: (row: T) => ReactNode;
  right?: boolean;
  phoneHide?: boolean;
}

/** On a phone every row becomes a card, with the first column as its title. */
export function Table<T>({ columns, rows, keyOf, empty = "Nothing here yet", pageSize = 25 }: {
  columns: Column<T>[];
  rows: T[];
  keyOf: (row: T) => string;
  empty?: ReactNode;
  pageSize?: number;
}) {
  const [page, setPage] = useState(1);
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, last);
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="stack-table w-full text-left text-sm text-slate-700 dark:text-slate-300">
          <thead className="border-y border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
            <tr>
              {columns.map((c, i) => <th key={i} className={cx("px-5 py-2.5 font-medium", c.right && "text-right")}>{c.title}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.slice((current - 1) * pageSize, current * pageSize).map((row) => (
              <tr key={keyOf(row)}>
                {columns.map((c, i) => (
                  <td key={i} data-label={i > 0 && c.title ? c.title : undefined} className={cx("px-5 py-3 align-middle", c.right && "text-right tabular-nums", c.phoneHide && "phone-hide")}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {last > 1 && <Pager page={current} last={last} total={rows.length} perPage={pageSize} onPage={setPage} />}
    </>
  );
}

export function Pager({ page, last, total, perPage, onPage }: { page: number; last: number; total: number; perPage: number; onPage: (page: number) => void }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-slate-200 dark:border-slate-800 ${MUTED}`}>
      <span>{(page - 1) * perPage + 1} to {Math.min(page * perPage, total)} of {total}</span>
      <div className="flex gap-2">
        <Button small disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button small disabled={page >= last} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

/** The first column of a list of people: the name, linked to the person's page, and one line below. */
export function PersonCell({ name, detail, to }: { name: string; detail?: ReactNode; to?: string }) {
  return (
    <div className="min-w-0 text-left">
      {to
        ? <Link to={to} className="font-medium text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline">{name}</Link>
        : <span className="font-medium text-slate-900 dark:text-white">{name}</span>}
      {detail && <div className="text-xs text-slate-500 dark:text-slate-400 break-words">{detail}</div>}
    </div>
  );
}

// ─── Status, numbers and messages ────────────────────────────

const TONES = {
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400",
  red: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400",
  blue: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
  grey: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};
export type Tone = keyof typeof TONES;

export const Badge = ({ tone = "grey", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>{children}</span>
);

export type Risk = "safe" | "warning" | "critical";
export const RISKS: { id: Risk; label: string; tone: Tone; bar: string }[] = [
  { id: "critical", label: "Critical", tone: "red", bar: "bg-rose-600" },
  { id: "warning", label: "Warning", tone: "amber", bar: "bg-amber-400" },
  { id: "safe", label: "Safe", tone: "green", bar: "bg-emerald-600" },
];
/** Critical first, then the lower attendance. */
export const byRisk = <T extends { status: string; attendance: number }>(a: T, b: T) =>
  RISKS.findIndex((r) => r.id === a.status) - RISKS.findIndex((r) => r.id === b.status) || a.attendance - b.attendance;

export function Status({ value }: { value: string }) {
  const risk = RISKS.find((r) => r.id === value.toLowerCase());
  return <Badge tone={risk?.tone}>{risk?.label ?? value}</Badge>;
}

/** How a group of students divides into critical, warning and safe. */
export function StatusBar({ counts }: { counts: Record<Risk, number> }) {
  const total = counts.safe + counts.warning + counts.critical;
  const parts = RISKS.filter((r) => counts[r.id] > 0);
  if (total === 0) return <span className={MUTED}>No students</span>;
  return (
    <div className="w-full min-w-40 text-left">
      <div className="flex gap-0.5 h-2 rounded-full overflow-hidden" aria-hidden>
        {parts.map((r) => <div key={r.id} className={r.bar} style={{ flexGrow: counts[r.id], flexBasis: 0 }} />)}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500 dark:text-slate-400">
        {parts.map((r) => (
          <span key={r.id} className="inline-flex items-center gap-1">
            <span className={`w-2 h-2 rounded-full ${r.bar}`} /> {counts[r.id]} {r.label.toLowerCase()}
          </span>
        ))}
      </div>
    </div>
  );
}

export const percent = (value: number | null | undefined) => (value == null ? "Not entered" : `${value}%`);

/** At most four numbers at the top of a page. */
export function Stats({ items }: { items: { label: string; value: ReactNode; hint?: string; tone?: "red" | "amber" | "green" }[] }) {
  const colour = { red: "text-rose-600 dark:text-rose-400", amber: "text-amber-600 dark:text-amber-400", green: "text-emerald-600 dark:text-emerald-400" };
  return (
    <dl className={cx("grid grid-cols-2 gap-4", items.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
      {items.map((s) => (
        <div key={s.label} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
          <dt className={MUTED}>{s.label}</dt>
          <dd className={cx("mt-1 text-2xl font-bold", s.tone ? colour[s.tone] : "text-slate-900 dark:text-white")}>{s.value}</dd>
          {s.hint && <dd className="mt-1 text-xs text-slate-500 dark:text-slate-400">{s.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

export interface Todo { text: ReactNode; to: string; action: string; urgent?: boolean }

/** What needs this person's attention, each with the page where it is done. */
export function TodoList({ items, done = "Nothing needs your attention right now." }: { items: Todo[]; done?: string }) {
  if (items.length === 0) return <Empty>{done}</Empty>;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {items.map((t, i) => (
        <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-sm text-slate-700 dark:text-slate-300">
          <span className="flex items-center gap-3 min-w-0">
            <span className={cx("w-2 h-2 rounded-full shrink-0", t.urgent ? "bg-rose-600" : "bg-amber-400")} /> <span className="min-w-0">{t.text}</span>
          </span>
          <LinkButton small kind="quiet" to={t.to}>{t.action}</LinkButton>
        </li>
      ))}
    </ul>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className={`px-5 py-10 text-center ${MUTED}`}>{children}</p>;

export const Notice = ({ tone = "blue", children }: { tone?: Tone; children: ReactNode }) => (
  <div role={tone === "red" ? "alert" : "status"} className={`px-4 py-3 rounded-lg text-sm ${TONES[tone]}`}>{children}</div>
);

export const Loading = () => (
  <div className="flex justify-center py-16" role="status" aria-label="Loading"><Loader2 className="w-6 h-6 animate-spin text-indigo-500" /></div>
);

// ─── Loading and saving ──────────────────────────────────────

/** Loads one address and keeps the latest answer. With null nothing is loaded. */
export function useLoad<T = any>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string }>({ path: null, data: null, error: "" });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let current = true; // the answer to an older question is ignored
    api(path)
      .then((res) => current && setState({ path, data: res.data, error: "" }))
      .catch((err) => current && setState({ path, data: null, error: err.message }));
    return () => {
      current = false;
    };
  }, [path, version]);
  const fresh = state.path === path;
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: fresh ? state.data : null, error: fresh ? state.error : "", reload };
}

/** Shows the spinner or the error until the data is there. */
export function Loaded<T>({ from, children }: { from: { data: T | null; error: string }; children: (data: T) => ReactNode }) {
  if (from.error) return <Notice tone="red">{from.error}</Notice>;
  return from.data === null ? <Loading /> : <>{children(from.data)}</>;
}

/** Runs one change at a time and tells the user how it went. Returns false when it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<any>, done?: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      const result = await action();
      toast.success(done ?? result?.message ?? "Saved");
      return true;
    } catch (err: any) {
      toast.error(err.message || "This did not work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export const send = (method: "POST" | "PUT" | "DELETE", path: string, body?: object) =>
  api(path, { method, ...(body && { body: JSON.stringify(body) }) });

export const dateText = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
