import { useState } from "react";
import { useSearchParams } from "react-router";
import { byRisk, Card, Filters, percent, PersonCell, SearchBox, Select, Status, Table, type Column } from "./kit";

export interface StudentRow {
  id: string;
  prn: string;
  name: string;
  department?: string;
  semester: number;
  division: string;
  mentor?: string | null; // left out when the list does not say
  attendance: number;
  internalMarks: number | null;
  status: string;
  lowIn: string[];
}

export const classOf = (s: Pick<StudentRow, "department" | "semester" | "division">) =>
  `${s.department ? `${s.department}, ` : ""}Sem ${s.semester}, ${s.division}`;

const SHOW: Record<string, { label: string; match: (s: StudentRow) => boolean }> = {
  all: { label: "All students", match: () => true },
  attention: { label: "Needing attention", match: (s) => s.status !== "safe" },
  critical: { label: "Critical", match: (s) => s.status === "critical" },
  warning: { label: "Warning", match: (s) => s.status === "warning" },
  attendance: { label: "Low attendance", match: (s) => s.lowIn.includes("attendance") },
  marks: { label: "Low marks", match: (s) => s.lowIn.includes("marks") },
  nomentor: { label: "Without a mentor", match: (s) => s.mentor === null },
};

export const studentColumns: Column<StudentRow>[] = [
  { title: "Student", cell: (s) => <PersonCell name={s.name} detail={s.prn} to={`/faculty/student/${s.id}`} /> },
  { title: "Class", cell: classOf },
  { title: "Attendance", cell: (s) => `${s.attendance}%`, right: true },
  { title: "CIE", cell: (s) => percent(s.internalMarks), right: true },
  {
    title: "Status",
    cell: (s) => (
      <span className="inline-flex flex-wrap items-center gap-x-2 max-sm:justify-end">
        <Status value={s.status} />
        {s.lowIn.length > 0 && <span className="text-xs text-slate-500 dark:text-slate-400">low {s.lowIn.join(" and ")}</span>}
      </span>
    ),
  },
];

/** A list of students with search and filters, the ones at risk first. Every page that lists students uses it. */
export function StudentList({ students, extra = [], empty = "No students here yet" }: { students: StudentRow[]; extra?: Column<StudentRow>[]; empty?: string }) {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const show = SHOW[params.get("show") ?? ""] ? params.get("show")! : "all";
  const hasMentors = students.some((s) => s.mentor !== undefined);
  const groups = [...new Set(students.map(classOf))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const text = query.trim().toLowerCase();
  const rows = students
    .filter((s) => SHOW[show].match(s) && (!group || classOf(s) === group) && (!text || `${s.name} ${s.prn}`.toLowerCase().includes(text)))
    .sort(byRisk);

  return (
    <>
      <Filters>
        <SearchBox value={query} onChange={setQuery} placeholder="Name or PRN" />
        {groups.length > 1 && (
          <Select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Class" className="sm:w-56">
            <option value="">All classes</option>
            {groups.map((g) => <option key={g}>{g}</option>)}
          </Select>
        )}
        <Select value={show} onChange={(e) => setParams(e.target.value === "all" ? {} : { show: e.target.value }, { replace: true })} aria-label="Show" className="sm:w-52">
          {Object.entries(SHOW).filter(([id]) => id !== "nomentor" || hasMentors).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
        </Select>
      </Filters>
      <Card flush title={`${rows.length} student${rows.length === 1 ? "" : "s"}`}>
        <Table
          columns={[...studentColumns, ...(hasMentors ? [{ title: "Mentor", cell: (s: StudentRow) => s.mentor ?? "Not assigned" }] : []), ...extra]}
          rows={rows}
          keyOf={(s) => s.id}
          empty={students.length === 0 ? empty : "No student matches these filters"}
        />
      </Card>
    </>
  );
}
