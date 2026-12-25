import { Loaded, Page, useLoad } from "../components/kit";
import { StudentList, type StudentRow } from "../components/student-list";

/** Everybody this teacher teaches, coordinates or mentors, each once. */
export function FacultyStudents() {
  const dashboard = useLoad("/faculty/me/dashboard");
  return (
    <Page title="Students" hint="The students of your classes and your mentees, those at risk first">
      <Loaded from={dashboard}>
        {(d) => <StudentList students={[...new Map<string, StudentRow>([...d.students, ...d.mentees].map((s: StudentRow) => [s.id, s])).values()]} />}
      </Loaded>
    </Page>
  );
}
