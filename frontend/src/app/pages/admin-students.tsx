import { useAuth } from "../contexts/auth-context";
import { accessOf, isSuper } from "../lib/access";
import { Loaded, Page, useLoad } from "../components/kit";
import { StudentList } from "../components/student-list";

export function AdminStudents() {
  const all = isSuper(accessOf(useAuth().user));
  const students = useLoad("/admin/students");
  return (
    <Page title="Students" hint={`Results of all students in the ${all ? "college" : "department"}, those at risk first`}>
      <Loaded from={students}>
        {(list) => <StudentList students={all ? list : list.map((s: any) => ({ ...s, department: undefined }))} />}
      </Loaded>
    </Page>
  );
}
