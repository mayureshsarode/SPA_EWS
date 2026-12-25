import { useCallback, useEffect, useState } from "react";
import { AdminLayout } from "../components/admin-layout";
import { Modal } from "../components/modal";
import { useAuth } from "../contexts/auth-context";
import { api } from "../lib/api";

interface Person { id: string; name: string; prn: string }
interface Batch {
  id: string;
  name: string;
  division: string;
  studentCount: number;
  students: Person[];
  mentor: { id: string; name: string } | null;
}
interface Department { id: string; code: string; name: string }
interface DivisionStat { division: string | null; semester: number; studentCount: number }

const FIELD = "mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white";
const CARD = "bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm";

/** Splits a division into batches, gives each batch a mentor and moves students between batches. */
export function AdminBatches() {
  const { user } = useAuth();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teachers, setTeachers] = useState<{ id: string; name: string; departmentId: string }[]>([]);
  const [code, setCode] = useState("");
  const [stats, setStats] = useState<DivisionStat[]>([]);
  const [selected, setSelected] = useState(""); // "4|SE-9"
  const [batches, setBatches] = useState<Batch[]>([]);
  const [withoutBatch, setWithoutBatch] = useState<Person[]>([]);
  const [size, setSize] = useState("20");
  const [splitting, setSplitting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(""); // the division whose batches are on the screen
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const [semester, division] = selected.split("|");
  const department = departments.find((d) => d.code === code);
  const wholeCollege = user?.role === "SUPER_ADMIN";
  const fail = (err: any) => setMessage({ text: err.message, bad: true });

  useEffect(() => {
    Promise.all([api("/admin/departments"), api("/admin/users?role=FACULTY")])
      .then(([d, u]) => {
        const own = d.data.filter((x: Department) => wholeCollege || x.id === user?.department?.id);
        setDepartments(own);
        setTeachers(u.data.filter((t: any) => t.active));
        setCode(own[0]?.code ?? "");
      })
      .catch(fail);
  }, [wholeCollege, user?.department?.id]);

  useEffect(() => {
    if (!code) return;
    let current = true; // ignore a slow answer for a department that is no longer selected
    setStats([]);
    setSelected("");
    api(`/admin/divisions/${code}`)
      .then(({ data }) => {
        if (!current) return;
        const list = data.divisionStats.filter((s: DivisionStat) => s.division);
        setStats(list);
        setSelected(list[0] ? `${list[0].semester}|${list[0].division}` : "");
      })
      .catch(fail);
    return () => { current = false; };
  }, [code]);

  const load = useCallback(async () => {
    if (!selected) return { batches: [], withoutBatch: [] };
    const [s, d] = selected.split("|");
    return (await api(`/admin/batches/${code}?semester=${s}&division=${encodeURIComponent(d)}`)).data;
  }, [code, selected]);

  const show = useCallback((data: { batches: Batch[]; withoutBatch: Person[] }) => {
    setBatches(data.batches);
    setWithoutBatch(data.withoutBatch);
    setLoaded(`${code}|${selected}`);
  }, [code, selected]);

  useEffect(() => {
    let current = true;
    load().then((data) => current && show(data)).catch(fail);
    return () => { current = false; };
  }, [load, show]);

  const run = async (path: string, method: string, body: object, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await api(path, { method, body: JSON.stringify(body) });
      show(await load());
      setMessage({ text: done });
    } catch (err: any) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const split = () => {
    setSplitting(false);
    run("/admin/batches/auto-create", "POST",
      { departmentCode: code, semester: Number(semester), division, batchSize: Number(size) }, `Division ${division} is split into batches`);
  };
  const setMentor = (b: Batch, mentorUserId: string) => {
    const mentor = teachers.find((t) => t.id === mentorUserId);
    if (!mentor || !confirm(`Make ${mentor.name} the mentor of all ${b.studentCount} students in batch ${b.name}?`)) return;
    run("/admin/batches/assign-mentor", "PUT", { batchId: b.id, mentorUserId }, `${mentor.name} is now the mentor of batch ${b.name}`);
  };
  const move = (s: Person, batchId: string) =>
    run("/admin/batches/assign-student", "PUT", { batchId, studentUserId: s.id }, `${s.name} moved to batch ${batches.find((b) => b.id === batchId)?.name}`);

  const ready = selected !== "" && loaded === `${code}|${selected}`; // before that, existing batches could be split unasked
  const total = batches.reduce((sum, b) => sum + b.studentCount, 0) + withoutBatch.length;
  const own = teachers.filter((t) => t.departmentId === department?.id);
  const others = teachers.filter((t) => t.departmentId !== department?.id);

  const studentList = (list: Person[], batchId?: string) => (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {list.map((s) => (
        <li key={s.id} className="py-2 flex items-center justify-between gap-3">
          <span className="min-w-0 text-sm text-slate-900 dark:text-white">
            {s.name} <span className="block text-xs text-slate-500 dark:text-slate-400">{s.prn}</span>
          </span>
          {batches.length > (batchId ? 1 : 0) && (
            <select
              value=""
              disabled={busy}
              onChange={(e) => move(s, e.target.value)}
              aria-label={`Move ${s.name} to another batch`}
              className="px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300"
            >
              <option value="" disabled>Move to</option>
              {batches.filter((b) => b.id !== batchId).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <AdminLayout activeItem="Batches">
      <div className="space-y-6 max-w-6xl mx-auto">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Batches</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Split a division into batches and give each batch a mentor</p>
        </div>

        <div className={`${CARD} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end`}>
          <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Department
            <select value={code} onChange={(e) => setCode(e.target.value)} className={FIELD}>
              {departments.map((d) => <option key={d.id} value={d.code}>{d.code}: {d.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Division
            <select value={selected} onChange={(e) => setSelected(e.target.value)} className={FIELD}>
              {stats.length === 0 && <option value="">No students</option>}
              {stats.map((s) => (
                <option key={`${s.semester}|${s.division}`} value={`${s.semester}|${s.division}`}>
                  {s.division}, semester {s.semester} ({s.studentCount} students)
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Students in one batch
            <input type="number" min={5} max={100} value={size} onChange={(e) => setSize(e.target.value)} className={FIELD} />
          </label>
          <button
            type="button"
            disabled={!ready || busy || !(Number(size) >= 5 && Number(size) <= 100)}
            onClick={() => (batches.length > 0 ? setSplitting(true) : split())}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-40"
          >
            {batches.length > 0 ? "Split again" : "Create batches"}
          </button>
        </div>

        {message && (
          <p role={message.bad ? "alert" : "status"} className={`p-3 rounded-xl text-sm ${message.bad ? "bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400" : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-400"}`}>
            {message.text}
          </p>
        )}

        {ready && batches.length === 0 && (
          <p className={`${CARD} text-sm text-slate-500 dark:text-slate-400`}>
            This division has no batches yet. Its {total} students will be divided in alphabetical order.
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
          {batches.map((b) => (
            <section key={b.id} className={`${CARD} min-w-0`}>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Batch {b.name} <span className="text-sm font-medium text-slate-500">{b.studentCount} students</span>
              </h2>
              <label className="block mt-3 text-sm font-semibold text-slate-700 dark:text-slate-300">
                Mentor
                <select value={b.mentor?.id ?? ""} disabled={busy} onChange={(e) => setMentor(b, e.target.value)} className={FIELD}>
                  <option value="" disabled>Not assigned</option>
                  <optgroup label={department?.name}>{own.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
                  <optgroup label="Other departments">{others.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
                </select>
              </label>
              <details className="mt-3">
                <summary className="py-2 text-sm font-semibold text-indigo-600 dark:text-indigo-400 cursor-pointer">Show students</summary>
                {studentList(b.students, b.id)}
              </details>
            </section>
          ))}
          {batches.length > 0 && withoutBatch.length > 0 && (
            <section className={`${CARD} min-w-0 border-amber-300 dark:border-amber-700`}>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Without a batch <span className="text-sm font-medium text-slate-500">{withoutBatch.length} students</span>
              </h2>
              {studentList(withoutBatch)}
            </section>
          )}
        </div>
      </div>

      {splitting && (
        <Modal title="Split this division again?" onClose={() => setSplitting(false)}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            All {total} students of {division} are divided again in alphabetical order, with {size} in one batch. Students you
            moved by hand go back to their alphabetical place. Batches that remain keep their mentor, and their new students get that mentor.
          </p>
          <div className="mt-5 flex justify-end gap-3">
            <button type="button" onClick={() => setSplitting(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm">Cancel</button>
            <button type="button" onClick={split} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">Split again</button>
          </div>
        </Modal>
      )}
    </AdminLayout>
  );
}
