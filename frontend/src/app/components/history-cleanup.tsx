import { useState } from "react";
import { api, saveText } from "../lib/api";
import { Modal } from "./modal";

const YEARS = [1, 2, 3, 5];

/** Deletes old history after saving a copy of exactly those entries on this computer. */
export function HistoryCleanup({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [years, setYears] = useState(2);
  const [copy, setCopy] = useState<{ before: string; count: number } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const entries = copy ? `${copy.count} ${copy.count === 1 ? "entry" : "entries"}` : "entries";

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (err: any) {
      setMessage(err.message);
      setCopy(null);
    } finally {
      setBusy(false);
    }
  };

  const download = () => run(async () => {
    const date = new Date();
    date.setFullYear(date.getFullYear() - years);
    const before = date.toLocaleDateString("en-CA");
    const { data } = await api(`/admin/audit-log/export?before=${before}`);
    if (data.count === 0) return setMessage(`There is no history older than ${years} year${years === 1 ? "" : "s"}.`);
    saveText(data.csv, `history-before-${before}.csv`);
    setCopy({ before, count: data.count });
  });

  const clean = () => run(async () => {
    await api("/admin/audit-log/cleanup", { method: "POST", body: JSON.stringify(copy) });
    onDone();
    onClose();
  });

  return (
    <Modal title="Clean old history" onClose={onClose}>
      <div className="space-y-4 text-sm text-slate-600 dark:text-slate-400">
        <label className="block font-semibold text-slate-700 dark:text-slate-300">
          Delete history older than
          <select
            value={years}
            onChange={(e) => { setYears(Number(e.target.value)); setCopy(null); setMessage(""); }}
            className="mt-2 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            {YEARS.map((y) => <option key={y} value={y}>{y} year{y === 1 ? "" : "s"}</option>)}
          </select>
        </label>
        <p>Step 1 saves a copy on this computer. Step 2 deletes those entries and cannot be undone. Marks, attendance and mentors' notes are not touched.</p>
        {message && <p role="alert" className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-400">{message}</p>}
        {copy && <p className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-400">Copy downloaded: {entries}. Check that the file opens before you delete.</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={download} disabled={busy} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold disabled:opacity-40">1. Download a copy</button>
          <button type="button" onClick={clean} disabled={busy || !copy} className="px-4 py-2 rounded-lg bg-rose-600 text-white font-semibold disabled:opacity-40">2. Delete {entries}</button>
        </div>
      </div>
    </Modal>
  );
}
