import { useState } from "react";
import { useAuth } from "../contexts/auth-context";
import { accessOf, isSuper } from "../lib/access";
import { Filters, Select, useLoad } from "./kit";

export interface Department { id: string; code: string; name: string; isFirstYear?: boolean }

/** The departments this person looks after: all of them, or only the own one. */
export function useDepartments(): Department[] {
  const { user } = useAuth();
  const all = isSuper(accessOf(user));
  const { data } = useLoad<Department[]>(all ? "/admin/departments" : null);
  if (all) return data ?? [];
  return user?.department ? [user.department] : [];
}

export interface Division {
  division: string;
  semester: number;
  studentCount: number;
  withoutMentor: number;
  withoutBatch: number;
  coordinator: { id: string; name: string } | null;
}

/** Department and semester, chosen at the top of a page, with the divisions in them. */
export function useDivisions() {
  const departments = useDepartments();
  const [departmentId, setDepartmentId] = useState("");
  const [chosen, setChosen] = useState(0);
  const department = departments.find((d) => d.id === departmentId) ?? departments[0] ?? null;
  const loaded = useLoad<{ divisionStats: Division[] }>(department && `/admin/divisions/${department.code}`);
  const all = loaded.data?.divisionStats ?? [];
  const semesters = [...new Set(all.map((d) => d.semester))];
  const semester = semesters.includes(chosen) ? chosen : semesters[0] ?? 0;

  const filters = (departments.length > 1 || semesters.length > 1) && (
    <Filters>
      {departments.length > 1 && (
        <Select value={department?.id} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Department" className="sm:w-72">
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      )}
      {semesters.length > 1 && (
        <Select value={semester} onChange={(e) => setChosen(Number(e.target.value))} aria-label="Semester" className="sm:w-40">
          {semesters.map((s) => <option key={s} value={s}>Semester {s}</option>)}
        </Select>
      )}
    </Filters>
  );
  return { department, semester, divisions: all.filter((d) => d.semester === semester), filters, loaded };
}
