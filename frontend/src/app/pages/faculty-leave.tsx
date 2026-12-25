import { useState } from "react";
import { Badge, Button, Card, Field, FormActions, FormGrid, Input, Loaded, Notice, Page, SearchBox, Select, send, Table, useAction, useLoad } from "../components/kit";
import { Modal } from "../components/modal";
import { classOf, type StudentRow } from "../components/student-list";
import { LEAVE_TYPES, leaveColumns } from "./admin-approvals";

const EMPTY = { leaveType: "DL", reason: "", dateFrom: "", dateTo: "", proofDocumentUrl: "" };

/** A mentor or class coordinator asks the HOD to excuse students, and sees what was decided. */
export function FacultyLeave() {
  const requests = useLoad("/leaves?mine=true&status=all");
  const [asking, setAsking] = useState(false);
  return (
    <Page title="Leave requests" hint="Ask your HOD to excuse students, for example for an event or illness" actions={<Button kind="primary" onClick={() => setAsking(true)}>New request</Button>}>
      <Loaded from={requests}>
        {(list) => (
          <Card flush>
            <Table
              rows={list}
              keyOf={(r: any) => r.id}
              empty="You have not asked for leave yet"
              columns={[
                ...leaveColumns,
                { title: "Status", cell: (r) => <Badge tone={r.status === "APPROVED" ? "green" : r.status === "REJECTED" ? "red" : "amber"}>{r.status === "PENDING" ? "Waiting" : r.status === "APPROVED" ? "Approved" : "Rejected"}</Badge> },
              ]}
            />
          </Card>
        )}
      </Loaded>
      {asking && <RequestForm onClose={() => setAsking(false)} onSaved={requests.reload} />}
    </Page>
  );
}

function RequestForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const dashboard = useLoad("/faculty/me/dashboard");
  const { busy, run } = useAction();
  const [form, setForm] = useState(EMPTY);
  const [chosen, setChosen] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const set = (field: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [field]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { ...form, dateTo: form.dateTo || undefined, proofDocumentUrl: form.proofDocumentUrl || undefined, studentIds: chosen };
    if (await run(() => send("POST", "/leaves/request", body), "Request sent to the HOD")) {
      onSaved();
      onClose();
    }
  };

  return (
    <Modal title="New leave request" onClose={onClose} wide>
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Type"><Select value={form.leaveType} onChange={set("leaveType")}>{Object.entries(LEAVE_TYPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Select></Field>
          <Field label="Reason"><Input required value={form.reason} onChange={set("reason")} /></Field>
          <Field label="First day"><Input required type="date" value={form.dateFrom} onChange={set("dateFrom")} /></Field>
          <Field label="Last day" hint="Leave empty for a single day"><Input type="date" min={form.dateFrom} value={form.dateTo} onChange={set("dateTo")} /></Field>
          <Field label="Link to a document (optional)" wide><Input type="url" placeholder="https://" value={form.proofDocumentUrl} onChange={set("proofDocumentUrl")} /></Field>
        </FormGrid>
        <div className="mt-5 space-y-3">
          <Loaded from={dashboard}>
            {(d) => {
              const mine = new Map<string, StudentRow>([...d.mentees, ...d.students.filter((s: any) => s.isCoordinated)].map((s: StudentRow) => [s.id, s]));
              const text = query.trim().toLowerCase();
              const shown = [...mine.values()].filter((s) => chosen.includes(s.id) || `${s.name} ${s.prn}`.toLowerCase().includes(text));
              if (mine.size === 0) return <Notice>You have no mentees and coordinate no division.</Notice>;
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-700 dark:text-slate-300">
                    <span className="font-medium">Students ({chosen.length} chosen)</span>
                    <SearchBox value={query} onChange={setQuery} placeholder="Name or PRN" />
                  </div>
                  <ul className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {shown.map((s) => (
                      <li key={s.id}>
                        <label className="flex items-center gap-3 px-3 py-2 text-sm text-slate-700 dark:text-slate-300">
                          <input type="checkbox" className="accent-indigo-600" checked={chosen.includes(s.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, s.id] : chosen.filter((id) => id !== s.id))} />
                          <span className="flex-1">{s.name}</span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">{classOf(s)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              );
            }}
          </Loaded>
        </div>
        <FormActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" busy={busy} disabled={chosen.length === 0}>Send request</Button>
        </FormActions>
      </form>
    </Modal>
  );
}
