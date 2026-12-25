import { useEffect, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";

interface Trends {
  attendance: { week: string; present: number; lectures: number; percent: number }[];
  marks: { test: string; percent: number | null; courses: number }[];
  courses: { name: string; code: string; tests: (number | null)[] }[];
  limits: { attendance_threshold: number; marks_threshold: number };
  maxMarks: number;
}

const COLOUR = "#6366f1"; // one series per chart, readable on the light and the dark background
const TICK = { fontSize: 12, fill: "#64748b" };
const weekName = (week: string) => new Date(`${week}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="min-w-0 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
      <h3 className="text-lg font-bold text-slate-900 dark:text-white">{title}</h3>
      <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{note}</p>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="h-56 flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 px-6">{children}</p>
);

function Tip({ active, payload, text }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="px-3 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white shadow">
      {text(payload[0].payload)}
    </div>
  );
}

const limitLine = (y: number) => (
  <ReferenceLine y={y} stroke="#64748b" strokeDasharray="4 4" label={{ value: `Limit ${y}%`, position: "insideBottomRight", fontSize: 12, fill: "#64748b" }} />
);

/** Attendance by week and marks by test, for the student's mentor. */
export function StudentTrends({ studentId }: { studentId: string }) {
  const [data, setData] = useState<Trends | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/faculty/students/${studentId}/trends`).then((res) => setData(res.data)).catch((err) => setError(err.message));
  }, [studentId]);

  if (error) return <p role="alert" className="text-sm text-rose-600">{error}</p>;
  if (!data) return <p className="text-sm text-slate-500">Loading charts...</p>;

  const marks = data.marks.filter((m) => m.percent !== null);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      <Card title="Attendance by week" note="All courses this semester. Lectures on approved leave are not counted.">
        {data.attendance.length === 0 ? (
          <Empty>The chart starts when teachers save attendance with a lecture date.</Empty>
        ) : (
          <ResponsiveContainer width="100%" height={224}>
            <LineChart data={data.attendance} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis dataKey="week" tickFormatter={weekName} tick={TICK} tickLine={false} axisLine={false} minTickGap={16} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={TICK} tickLine={false} axisLine={false} unit="%" />
              {limitLine(data.limits.attendance_threshold)}
              <Tooltip content={<Tip text={(w: Trends["attendance"][number]) => `Week of ${weekName(w.week)}: ${w.percent}% (${w.present} of ${w.lectures} lectures)`} />} />
              <Line dataKey="percent" stroke={COLOUR} strokeWidth={2} dot={{ r: 4, fill: COLOUR, strokeWidth: 0 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </Card>

      <Card title="Marks by CIE test" note="Average of the courses with marks entered.">
        {marks.length === 0 ? (
          <Empty>No CIE marks are entered yet.</Empty>
        ) : (
          <ResponsiveContainer width="100%" height={224}>
            <BarChart data={data.marks} margin={{ top: 20, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis dataKey="test" tick={TICK} tickLine={false} axisLine={false} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={TICK} tickLine={false} axisLine={false} unit="%" />
              {limitLine(data.limits.marks_threshold)}
              <Tooltip cursor={{ fill: "#94a3b8", fillOpacity: 0.12 }} content={<Tip text={(m: Trends["marks"][number]) => (m.percent === null ? `${m.test}: not entered` : `${m.test}: ${m.percent}% (${m.courses} course${m.courses === 1 ? "" : "s"})`)} />} />
              <Bar dataKey="percent" fill={COLOUR} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
                <LabelList dataKey="percent" position="top" formatter={(v: number | null) => (v === null ? "" : `${v}%`)} fontSize={12} fill="#64748b" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
        {data.courses.length > 0 && (
          <div className="overflow-x-auto mt-4">
            <table className="w-full text-sm text-slate-700 dark:text-slate-300">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3 font-medium">Marks out of {data.maxMarks}</th>
                  {data.marks.map((m) => <th key={m.test} className="py-2 pl-3 text-right font-medium whitespace-nowrap">{m.test}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.courses.map((c) => (
                  <tr key={c.code}>
                    <td className="py-2 pr-3">{c.name}</td>
                    {c.tests.map((t, i) => <td key={i} className="py-2 pl-3 text-right tabular-nums">{t ?? "–"}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
