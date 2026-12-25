import { useAuth } from "../contexts/auth-context";
import { accessOf, decides, isSuper, managesData } from "../lib/access";
import { Card, Loaded, Page, percent, StatusBar, Stats, Table, TodoList, useLoad, type Todo } from "../components/kit";

const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function todoFor(access: ReturnType<typeof accessOf>, data: any): Todo[] {
  const { todo, riskDistribution } = data;
  const items: (Todo & { count: number; show: boolean })[] = [
    { show: decides(access), count: todo.pendingLeaves, urgent: true, text: `${some(todo.pendingLeaves, "leave request is", "leave requests are")} waiting for a decision`, to: "/admin/approvals", action: "Decide" },
    { show: decides(access), count: riskDistribution.critical, urgent: true, text: `${some(riskDistribution.critical, "student is", "students are")} critical`, to: "/admin/students?show=critical", action: "See students" },
    { show: isSuper(access), count: todo.departmentsWithoutHod, text: `${some(todo.departmentsWithoutHod, "department has", "departments have")} no HOD`, to: "/admin/departments", action: "Choose HOD" },
    { show: decides(access), count: todo.divisionsWithoutCoordinator, text: `${some(todo.divisionsWithoutCoordinator, "division has", "divisions have")} no class coordinator`, to: "/admin/mentors", action: "Choose" },
    { show: decides(access), count: todo.withoutMentor, text: `${some(todo.withoutMentor, "student has", "students have")} no mentor`, to: "/admin/students?show=nomentor", action: "See students" },
    { show: managesData(access), count: todo.withoutBatch, text: `${some(todo.withoutBatch, "student is", "students are")} not in a batch`, to: "/admin/batches", action: "Make batches" },
  ];
  return items.filter((i) => i.show && i.count > 0);
}

/** The start page of everyone who runs a department or the college. */
export function AdminDashboard() {
  const { user } = useAuth();
  const access = accessOf(user);
  const all = isSuper(access);
  const overview = useLoad("/admin/dashboard");
  const results = useLoad(decides(access) ? "/admin/leadership" : null);

  return (
    <Page title={all ? "College overview" : `${user?.department?.name} overview`} hint={`Welcome, ${user?.name}`}>
      <Loaded from={overview}>
        {(d) => (
          <>
            <Stats
              items={[
                { label: "Students", value: d.totalStudents },
                { label: "Teachers", value: d.totalFaculty },
                { label: "Needing attention", value: d.activeAlerts, hint: `${d.riskDistribution.critical} critical, ${d.riskDistribution.warning} warning`, tone: d.riskDistribution.critical ? "red" : undefined },
                { label: "Safe", value: d.riskDistribution.safe, tone: "green" },
              ]}
            />
            <Card title="What to do now" flush><TodoList items={todoFor(access, d)} /></Card>
          </>
        )}
      </Loaded>
      {decides(access) && <Loaded from={results}>{(r) => <Results data={r} all={all} />}</Loaded>}
    </Page>
  );
}

function Results({ data, all }: { data: any; all: boolean }) {
  const rows = all
    ? data.departments.filter((d: any) => d.studentCount > 0)
    : Object.entries(data.departments[0]?.semesters ?? {}).map(([semester, s]: [string, any]) => ({
        id: semester,
        name: `Semester ${semester}`,
        studentCount: s.total,
        riskDistribution: { critical: s.critical, warning: s.atRisk - s.critical, safe: s.total - s.atRisk },
      }));
  const { IMPROVED = 0, NO_CHANGE = 0, WORSE = 0, PENDING = 0 } = data.followUps;
  const reviewed = IMPROVED + NO_CHANGE + WORSE;
  return (
    <>
      <Card title={all ? "Departments" : "Semesters"} hint="How the students divide into critical, warning and safe" flush>
        <Table
          rows={rows}
          keyOf={(r: any) => r.id}
          empty="No students yet"
          columns={[
            { title: all ? "Department" : "Semester", cell: (r: any) => <span className="font-medium text-slate-900 dark:text-white">{r.name}</span> },
            { title: "Students", cell: (r: any) => r.studentCount, right: true },
            { title: "Status", cell: (r: any) => <StatusBar counts={r.riskDistribution} /> },
            ...(all ? [
              { title: "Attendance", cell: (r: any) => `${r.avgAttendance}%`, right: true },
              { title: "CIE", cell: (r: any) => percent(r.avgMarks), right: true },
            ] : []),
          ]}
        />
      </Card>
      <Card title="Mentor follow-ups">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {reviewed === 0 ? "No follow-up has been reviewed yet." : `${IMPROVED} of ${reviewed} reviewed students improved after their mentor acted.`}
          {PENDING > 0 && ` ${PENDING} still open.`}
        </p>
      </Card>
    </>
  );
}
