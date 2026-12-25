import { useState } from "react";
import { api, downloadFile } from "../lib/api";
import { Modal } from "./modal";

interface Result {
  students: number;
  marks: number;
  replaced: number;
  missing: number;
  errors: { row: number; message: string }[];
}

const MAX_BYTES = 80_000; // a class of 80 students is about 5 KB

/** Imports CIE marks of one class from a CSV file: choose, check, then save. */
export function MarksImport({ offeringId, course, onClose, onSaved }: {
  offeringId: string;
  course: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (text: string, checkOnly: boolean) => {
    setBusy(true);
    setError("");
    try {
      const res = await api(`/marks/${offeringId}/import`, { method: "POST", body: JSON.stringify({ csv: text, checkOnly }) });
      if (checkOnly) return setResult(res.data);
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const choose = async (file: File | undefined) => {
    setResult(null);
    setError("");
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) return setError('This is an Excel file. In Excel choose "Save as" and the type CSV.');
    if (file.size > MAX_BYTES) return setError("This file is too large for one class.");
    const text = await file.text();
    setCsv(text);
    await send(text, true);
  };

  const ready = result && result.errors.length === 0 && result.marks > 0;

  return (
    <Modal title="Import CIE marks" onClose={onClose}>
      <div className="space-y-5 text-sm text-slate-600 dark:text-slate-400">
        <p className="font-semibold text-slate-900 dark:text-white">{course}</p>
        <div>
          <p className="mb-2">1. Download the class list, fill in the marks out of 50 in Excel, and save it as CSV. Write AB for an absent student. Empty cells change nothing.</p>
          <button
            type="button"
            onClick={() => downloadFile(`/marks/${offeringId}/sheet`, "cie-marks.csv").catch((err) => setError(err.message))}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
          >
            Download class list
          </button>
        </div>
        <label className="block">
          2. Choose the filled file. It is checked first, and nothing is saved yet.
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(e) => choose(e.target.files?.[0])}
            className="mt-2 block w-full text-sm file:mr-3 file:px-4 file:py-2 file:rounded-lg file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-semibold"
          />
        </label>

        {error && <p role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400">{error}</p>}

        {result && result.errors.length > 0 && (
          <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400">
            <p className="font-semibold mb-2">Nothing can be saved until these rows are corrected:</p>
            <ul className="space-y-1 max-h-48 overflow-y-auto">
              {result.errors.map((e, i) => <li key={i}>Row {e.row}: {e.message}</li>)}
            </ul>
          </div>
        )}
        {result && result.errors.length === 0 && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-400">
            {result.marks === 0
              ? "The file is correct but has no new marks."
              : `The file is correct: ${result.marks} marks for ${result.students} students.`}
            {result.replaced > 0 && ` ${result.replaced} of them replace a saved mark.`}
            {result.missing > 0 && ` ${result.missing} students of this class are not in the file; their marks stay as they are.`}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button>
          <button
            type="button"
            onClick={() => send(csv, false)}
            disabled={!ready || busy}
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold disabled:opacity-40"
          >
            Save marks
          </button>
        </div>
      </div>
    </Modal>
  );
}
