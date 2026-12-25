import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { Modal } from "./modal";

type Status = "PRESENT" | "ABSENT" | "DL" | "EXEMPT";
interface Student { enrollmentId: string; name: string; status: Status }

const LABELS: Record<Status, string> = { PRESENT: "Present", DL: "DL", EXEMPT: "Exempted", ABSENT: "Absent" };
const COLOURS: Record<Status, string> = {
  PRESENT: "bg-emerald-500 text-white",
  DL: "bg-indigo-500 text-white",
  EXEMPT: "bg-indigo-500 text-white",
  ABSENT: "bg-rose-500 text-white",
};

/** Shows one saved lecture and lets the teacher or HOD correct single students. */
export function LectureEditor({ offeringId, lectureId, onClose, onSaved }: {
  offeringId: string;
  lectureId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [lecture, setLecture] = useState<{ date: string; editable: boolean; students: Student[] } | null>(null);
  const [changes, setChanges] = useState<Record<string, Status>>({});
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const path = `/attendance/${offeringId}/lectures/${lectureId}`;

  useEffect(() => {
    api(path).then((res) => setLecture(res.data)).catch((err) => setError(err.message));
  }, [path]);

  const count = Object.keys(changes).length;
  const choose = (s: Student, status: Status) =>
    setChanges((all) => {
      const { [s.enrollmentId]: _old, ...rest } = all;
      return status === s.status ? rest : { ...rest, [s.enrollmentId]: status };
    });

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const entries = Object.entries(changes).map(([enrollmentId, status]) => ({ enrollmentId, status }));
      await api(path, { method: "PUT", body: JSON.stringify({ entries }) });
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const shown = lecture?.students.filter((s) => s.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];

  return (
    <Modal title={lecture ? `Lecture of ${new Date(lecture.date).toLocaleDateString()}` : "Lecture"} onClose={onClose} wide>
      {error && <p role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-700 dark:text-rose-400">{error}</p>}
      {!lecture && !error && <p className="text-sm text-slate-500">Loading...</p>}
      {lecture && (
        <>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
            {lecture.editable
              ? "Change only the students marked wrongly. Totals update at once, and the change is recorded."
              : "This lecture is more than 7 days old. Ask your HOD to correct it."}
          </p>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a student"
            aria-label="Find a student"
            className="w-full mb-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
          />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map((s) => {
              const current = changes[s.enrollmentId] ?? s.status;
              const options: Status[] = s.status === "EXEMPT" ? ["PRESENT", "EXEMPT", "ABSENT"] : ["PRESENT", "DL", "ABSENT"];
              return (
                <li key={s.enrollmentId} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-900 dark:text-white">
                    {s.name}
                    {changes[s.enrollmentId] && <span className="ml-2 text-xs text-amber-600">was {LABELS[s.status]}</span>}
                  </span>
                  <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                    {options.map((o) => (
                      <button
                        key={o}
                        type="button"
                        disabled={!lecture.editable}
                        aria-pressed={current === o}
                        onClick={() => choose(s, o)}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold ${current === o ? COLOURS[o] : "text-slate-500 dark:text-slate-400"}`}
                      >
                        {LABELS[o]}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          {lecture.editable && (
            <div className="sticky -bottom-5 -mb-5 py-4 bg-white dark:bg-slate-900 flex justify-end gap-3">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-300">Cancel</button>
              <button type="button" onClick={save} disabled={count === 0 || saving} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold disabled:opacity-40">
                {saving ? "Saving..." : `Save ${count || ""} change${count === 1 ? "" : "s"}`}
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
