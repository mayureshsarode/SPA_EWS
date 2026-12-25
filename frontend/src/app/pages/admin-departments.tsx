import { useState } from "react";
import { Badge, Button, Card, ConfirmButton, Field, FormActions, FormGrid, Input, Loaded, Page, PersonCell, Select, send, Table, useAction, useLoad } from "../components/kit";
import { Modal } from "../components/modal";

/** The departments of the college: their HOD, and whether they are in use. */
export function AdminDepartments() {
  const departments = useLoad("/admin/departments?hidden=true");
  const people = useLoad("/admin/users?role=FACULTY");
  const { busy, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", code: "" });

  const change = async (method: "POST" | "PUT" | "DELETE", path: string, body?: object, done?: string) => {
    const ok = await run(() => send(method, path, body), done);
    if (ok) {
      departments.reload();
      people.reload();
    }
    return ok;
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await change("POST", "/admin/departments", form, "Department added")) {
      setAdding(false);
      setForm({ name: "", code: "" });
    }
  };

  return (
    <Page title="Departments" hint="Hide a department that is not in use. Nothing is deleted, and it can be shown again at any time." actions={<Button kind="primary" onClick={() => setAdding(true)}>Add department</Button>}>
      <Loaded from={departments}>
        {(list) => (
          <Card flush>
            <Table
              rows={list}
              keyOf={(d: any) => d.id}
              columns={[
                { title: "Department", cell: (d: any) => <PersonCell name={d.name} detail={d.code} /> },
                { title: "Students", cell: (d: any) => d.studentCount, right: true },
                { title: "Teachers", cell: (d: any) => d.facultyCount, right: true },
                {
                  title: "HOD",
                  cell: (d: any) => (
                    <Select aria-label={`HOD of ${d.name}`} disabled={busy || !d.active || !people.data} value={d.hod?.id ?? ""} className="sm:w-64 max-sm:w-48"
                      onChange={(e) => change("PUT", `/admin/departments/${d.id}/hod`, { facultyUserId: e.target.value })}>
                      <option value="" disabled>Not chosen</option>
                      {d.hod && !d.active && <option value={d.hod.id}>{d.hod.name}</option>}
                      {(people.data ?? []).filter((t: any) => t.departmentId === d.id && (t.active || t.id === d.hod?.id)).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </Select>
                  ),
                },
                { title: "Status", cell: (d: any) => <Badge tone={d.active ? "green" : "grey"}>{d.active ? "In use" : "Hidden"}</Badge> },
                {
                  title: "",
                  right: true,
                  cell: (d: any) => (
                    <ConfirmButton
                      small
                      title={d.active ? `Hide ${d.name}?` : `Show ${d.name} again?`}
                      text={d.active
                        ? `Its ${d.studentCount} students and ${d.facultyCount} teachers disappear from all lists, counts and reports, and cannot sign in. All records are kept.`
                        : "Its students and teachers appear again and can sign in."}
                      yes={d.active ? "Hide department" : "Show department"}
                      onYes={() => change("PUT", `/admin/departments/${d.id}/status`, { active: !d.active })}
                    >
                      {d.active ? "Hide" : "Show"}
                    </ConfirmButton>
                  ),
                },
              ]}
            />
          </Card>
        )}
      </Loaded>
      {adding && (
        <Modal title="Add department" onClose={() => setAdding(false)}>
          <form onSubmit={add}>
            <FormGrid>
              <Field label="Name"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Short code" hint="For example CE"><Input required maxLength={8} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
            </FormGrid>
            <FormActions><Button onClick={() => setAdding(false)}>Cancel</Button><Button type="submit" kind="primary" busy={busy}>Add department</Button></FormActions>
          </form>
        </Modal>
      )}
    </Page>
  );
}
