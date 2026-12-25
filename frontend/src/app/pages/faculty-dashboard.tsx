import { useAuth } from "../contexts/auth-context";
import { byRisk, Card, dateText, LinkButton, Loaded, Page, StatusBar, Stats, Table, TodoList, useLoad, type Todo } from "../components/kit";
import { studentColumns, type StudentRow } from "../components/student-list";

const SHOWN = 8;

/** The start page of a teacher: what to do now, the students at risk and the own classes. */
export function FacultyDashboard() {
  const { user } = useAuth();
  const dashboard = useLoad("/faculty/me/dashboard");
  const followUps = useLoad("/faculty/me/follow-ups");

  return (
    <Page title="Dashboard" hint={`Welcome, ${user?.name}`}>
      <Loaded from={dashboard}>
        {(d) => {
          const people = new Map<string, StudentRow>([...d.students, ...d.mentees].map((s: StudentRow) => [s.id, s]));
          const attention = [...people.values()].filter((s) => s.status !== "safe").sort(byRisk);
          const open: any[] = followUps.data?.open ?? [];
          const due = open.filter((f) => f.reviewDate && f.reviewDate <= new Date().toLocaleDateString("en-CA"));
          const critical = d.mentees.filter((s: StudentRow) => s.status === "critical" && !open.some((f) => f.studentId === s.id));
          const todo: Todo[] = [
            ...due.map((f) => ({ urgent: true, text: `Check whether ${f.studentName} has improved (due ${dateText(f.reviewDate)})`, to: `/faculty/student/${f.studentId}?tab=follow-ups`, action: "Record result" })),
            ...critical.map((s: StudentRow) => ({ text: `${s.name} is critical and has no open follow-up`, to: `/faculty/student/${s.id}?tab=follow-ups`, action: "Add follow-up" })),
          ];
          return (
            <>
              <Stats
                items={[
                  { label: "My classes", value: d.courses.length },
                  { label: "Students", value: people.size },
                  { label: "Needing attention", value: attention.length, tone: attention.length ? "red" : undefined },
                  { label: "My mentees", value: d.mentees.length },
                ]}
              />
              <Card title="What to do now" hint={todo.length > SHOWN ? `The first ${SHOWN} of ${todo.length}` : undefined} flush><TodoList items={todo.slice(0, SHOWN)} /></Card>
              {d.courses.length > 0 && (
                <Card title="My classes" flush>
                  <Table
                    rows={d.courses}
                    keyOf={(c: any) => c.id}
                    columns={[
                      { title: "Course", cell: (c: any) => <span><span className="font-medium text-slate-900 dark:text-white">{c.courseName}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{c.courseCode}, Sem {c.semester}, {c.division}</span></span> },
                      { title: "Lectures", cell: (c: any) => c.lecturesConducted, right: true },
                      { title: "Students", cell: (c: any) => <StatusBar counts={{ safe: c.safeStudents, warning: c.warningStudents, critical: c.criticalStudents }} /> },
                      {
                        title: "",
                        right: true,
                        cell: (c: any) => (
                          <span className="inline-flex gap-2">
                            <LinkButton small to={`/faculty/attendance?class=${c.id}`}>Attendance</LinkButton>
                            <LinkButton small to={`/faculty/cie-marks?class=${c.id}`}>Marks</LinkButton>
                          </span>
                        ),
                      },
                    ]}
                  />
                </Card>
              )}
              <Card title="Students needing attention" flush actions={<LinkButton small to="/faculty/students?show=attention">See all</LinkButton>}>
                <Table rows={attention.slice(0, SHOWN)} keyOf={(s) => s.id} columns={studentColumns} empty="All your students are safe" />
              </Card>
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
