import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { api } from "../lib/api";

const ACTIONS: Record<string, string> = {
  COUNSELLING_SESSION: "Counselling session",
  MENTORING_MEETING: "Mentoring meeting",
  PHONE_CALL: "Phone call home",
  REMEDIAL_CLASS: "Remedial class",
  WARNING_LETTER_SENT: "Warning letter sent",
  OTHER: "Other",
};

const OUTCOMES: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Open", className: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400" },
  IMPROVED: { label: "Improved", className: "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400" },
  NO_CHANGE: { label: "No change", className: "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300" },
  WORSE: { label: "Worse", className: "bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400" },
};

const fieldClass =
  "w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white p-2 rounded-lg text-sm";

function Figures({ label, value }: { label: string; value: any }) {
  return (
    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-600 dark:text-slate-300">
      <span className="font-bold">{label}:</span> attendance {value.attendance}%, CIE {value.marks != null ? `${value.marks}%` : "not entered"}, {value.status}
    </div>
  );
}

/** What was done for a student, and whether it helped. */
export function FollowUps({ studentId }: { studentId: string }) {
  const [data, setData] = useState<{ now: any; items: any[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ action: "COUNSELLING_SESSION", notes: "", reviewDate: "" });
  const [review, setReview] = useState<{ id: string; outcome: string; notes: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = () =>
    api(`/faculty/students/${studentId}/follow-ups`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.message));

  useEffect(() => {
    load();
  }, [studentId]);

  const save = async (e: React.FormEvent, endpoint: string, method: string, body: object, done: () => void) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api(endpoint, { method, body: JSON.stringify(body) });
      done();
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">Follow-ups</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">Record what you did, then come back later and record whether it helped.</p>
        </div>
        <button onClick={() => setAdding(!adding)} className="px-4 py-2 bg-indigo-600 text-white rounded-xl font-bold flex gap-2 items-center text-sm">
          <Plus className="w-4 h-4" /> Add follow-up
        </button>
      </div>

      {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}

      {adding && (
        <form
          onSubmit={(e) =>
            save(e, `/faculty/students/${studentId}/follow-ups`, "POST", { ...form, reviewDate: form.reviewDate || undefined }, () => {
              setAdding(false);
              setForm({ action: "COUNSELLING_SESSION", notes: "", reviewDate: "" });
            })
          }
          className="grid sm:grid-cols-2 gap-4 p-4 rounded-xl border border-indigo-200 dark:border-indigo-900"
        >
          <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Action taken
            <select className={fieldClass} value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })}>
              {Object.entries(ACTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Check again on (optional)
            <input type="date" className={fieldClass} value={form.reviewDate} onChange={(e) => setForm({ ...form, reviewDate: e.target.value })} />
          </label>
          <label className="sm:col-span-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            Notes
            <textarea required rows={3} className={fieldClass} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div className="sm:col-span-2 flex justify-end gap-3">
            <button type="button" onClick={() => setAdding(false)} className="px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg text-sm">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold disabled:opacity-50">Save</button>
          </div>
        </form>
      )}

      {data?.items.length === 0 && !adding && (
        <p className="text-center text-slate-500 dark:text-slate-400 py-8">No follow-ups recorded for this student.</p>
      )}

      {data?.items.map((f) => (
        <div key={f.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-sm text-slate-900 dark:text-white">{ACTIONS[f.action] ?? f.action.replaceAll("_", " ").toLowerCase()}</span>
            {f.outcome && <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${OUTCOMES[f.outcome].className}`}>{OUTCOMES[f.outcome].label}</span>}
            <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto">{new Date(f.createdAt).toLocaleDateString()} · {f.createdBy}</span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{f.notes}</p>
          {f.before && (
            <div className="flex flex-wrap gap-2">
              <Figures label="Before" value={f.before} />
              <Figures label={f.after ? "At review" : "Now"} value={f.after ?? data.now} />
            </div>
          )}
          {f.outcomeNotes && <p className="text-sm text-slate-600 dark:text-slate-300"><strong>Result:</strong> {f.outcomeNotes}</p>}
          {f.outcome === "PENDING" && review?.id !== f.id && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">{f.reviewDate ? `Check again on ${new Date(f.reviewDate).toLocaleDateString()}` : "No review date set"}</span>
              <button onClick={() => setReview({ id: f.id, outcome: f.suggestedOutcome, notes: "" })} className="px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-400 text-xs font-bold">
                Record result
              </button>
            </div>
          )}
          {review?.id === f.id && (
            <form onSubmit={(e) => save(e, `/faculty/follow-ups/${f.id}/review`, "PUT", { outcome: review!.outcome, notes: review!.notes }, () => setReview(null))} className="flex flex-wrap items-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-700">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Result (suggested from the figures)
                <select className={fieldClass} value={review!.outcome} onChange={(e) => setReview({ ...review!, outcome: e.target.value })}>
                  {["IMPROVED", "NO_CHANGE", "WORSE"].map((o) => <option key={o} value={o}>{OUTCOMES[o].label}</option>)}
                </select>
              </label>
              <label className="flex-1 min-w-48 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Notes (optional)
                <input className={fieldClass} value={review!.notes} onChange={(e) => setReview({ ...review!, notes: e.target.value })} />
              </label>
              <button type="button" onClick={() => setReview(null)} className="px-3 py-2 text-sm">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold disabled:opacity-50">Save result</button>
            </form>
          )}
        </div>
      ))}
    </div>
  );
}
