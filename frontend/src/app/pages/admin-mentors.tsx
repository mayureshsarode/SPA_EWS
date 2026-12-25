import { useDivisions } from "../components/department-filter";
import { Card, ConfirmButton, Loaded, Page, Select, send, Table, useAction, useLoad } from "../components/kit";

/** Who looks after which students: a coordinator per division and a mentor per batch. */
export function AdminMentors() {
  const { department, semester, divisions, filters, loaded } = useDivisions();
  const batches = useLoad(department && semester ? `/admin/batches/${department.code}?semester=${semester}` : null);
  const people = useLoad("/admin/users?role=FACULTY");
  const { busy, run } = useAction();
  const teachers = (people.data ?? []).filter((t: any) => t.active && t.departmentId === department?.id);

  const save = async (path: string, body: object, method: "PUT" | "POST" = "PUT") => {
    const ok = await run(async () => {
      const res = await send(method, path, body);
      return res.data?.message ? res.data : res;
    });
    loaded.reload();
    batches.reload();
    return ok;
  };

  const choice = (label: string, current: { id: string; name: string } | null, choose: (id: string) => void) => (
    <Select aria-label={label} value={current?.id ?? ""} disabled={busy || !people.data} onChange={(e) => choose(e.target.value)} className="sm:w-72 max-sm:w-48">
      <option value="" disabled>Not chosen</option>
      {current && !teachers.some((t: any) => t.id === current.id) && <option value={current.id}>{current.name}</option>}
      {teachers.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </Select>
  );

  return (
    <Page title="Mentors and coordinators" hint="A coordinator looks after a division, a mentor after a batch of about 20 students">
      {filters}
      <Loaded from={loaded}>
        {() => (
          <Card title="Class coordinators" flush>
            <Table
              rows={divisions}
              keyOf={(d) => d.division}
              empty="There are no students in this department yet"
              columns={[
                { title: "Division", cell: (d) => <span className="font-medium text-slate-900 dark:text-white">{d.division}</span> },
                { title: "Students", cell: (d) => d.studentCount, right: true },
                {
                  title: "Class coordinator",
                  cell: (d) => choice(`Class coordinator of ${d.division}`, d.coordinator, (facultyUserId) =>
                    save("/admin/assignments/cc", { facultyUserId, departmentId: department!.id, semester, division: d.division })),
                },
              ]}
            />
          </Card>
        )}
      </Loaded>
      {semester > 0 && (
        <Loaded from={batches}>
          {(data) => (
            <Card
              flush
              title="Mentors"
              hint={data.withoutBatch.length > 0 && `${data.withoutBatch.length} students are not in a batch yet`}
              actions={
                <ConfirmButton
                  title="Share the batches among the teachers?"
                  text={<p>Every batch of semester {semester} without a mentor gets a teacher of {department?.name}, as evenly as possible. Divisions without batches are divided first. Mentors you have already chosen stay.</p>}
                  yes="Share batches"
                  onYes={() => save("/admin/batches/share-mentors", { departmentCode: department!.code, semester }, "POST")}
                >
                  Share among teachers
                </ConfirmButton>
              }
            >
              <Table
                rows={data.batches}
                keyOf={(b: any) => b.id}
                empty="There are no batches yet. Sharing them among the teachers makes them."
                columns={[
                  { title: "Batch", cell: (b: any) => <span className="font-medium text-slate-900 dark:text-white">{b.name}</span> },
                  { title: "Division", cell: (b: any) => b.division },
                  { title: "Students", cell: (b: any) => b.studentCount, right: true },
                  { title: "Mentor", cell: (b: any) => choice(`Mentor of batch ${b.name}`, b.mentor, (mentorUserId) => save("/admin/batches/assign-mentor", { batchId: b.id, mentorUserId })) },
                ]}
              />
            </Card>
          )}
        </Loaded>
      )}
    </Page>
  );
}
