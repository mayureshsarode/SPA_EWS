import { useState } from "react";
import { Card, ConfirmButton, dateText, Loaded, Page, PersonCell, send, Table, Tabs, useAction, useLoad, type Column } from "../components/kit";

export const LEAVE_TYPES: Record<string, string> = { DL: "Duty leave", EXEMPTION: "Exemption" };
export const leaveDates = (r: any) =>
  !r.dateFrom ? "No dates" : r.dateTo && r.dateTo !== r.dateFrom ? `${dateText(r.dateFrom)} to ${dateText(r.dateTo)}` : dateText(r.dateFrom);

/** The columns that every list of leave requests has. */
export const leaveColumns: Column<any>[] = [
  { title: "Student", cell: (r) => <PersonCell name={r.student.name} detail={LEAVE_TYPES[r.leaveType]} to={`/faculty/student/${r.student.id}`} /> },
  { title: "Dates", cell: leaveDates },
  {
    title: "Reason",
    cell: (r) => (
      <span className="break-words">
        {r.reason}
        {r.proofDocumentUrl && <> <a href={r.proofDocumentUrl} target="_blank" rel="noreferrer" className="text-indigo-600 dark:text-indigo-400 hover:underline">Document</a></>}
      </span>
    ),
  },
];

type Tab = "PENDING" | "APPROVED" | "REJECTED";

export function AdminApprovals() {
  const requests = useLoad<any[]>("/leaves?status=all");
  const { run } = useAction();
  const [tab, setTab] = useState<Tab>("PENDING");
  const count = (status: Tab) => requests.data?.filter((r) => r.status === status).length;

  const decide = (r: any, status: "approved" | "rejected") => async () => {
    const ok = await run(() => send("PUT", `/leaves/${r.id}/status`, { status }), `Request ${status}`);
    requests.reload();
    return ok;
  };

  return (
    <Page title="Leave approvals" hint="Lectures missed on approved leave are not counted as absent">
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "PENDING", label: "Waiting", count: count("PENDING") }, { id: "APPROVED", label: "Approved", count: count("APPROVED") }, { id: "REJECTED", label: "Rejected", count: count("REJECTED") }]} />
      <Loaded from={requests}>
        {(list) => (
          <Card flush>
            <Table
              rows={list.filter((r) => r.status === tab)}
              keyOf={(r) => r.id}
              empty={tab === "PENDING" ? "No request is waiting for a decision" : "No requests here"}
              columns={[
                ...leaveColumns,
                { title: "Asked by", cell: (r) => r.requester.name },
                tab === "PENDING"
                  ? {
                      title: "",
                      right: true,
                      cell: (r) => r.canResolve && (
                        <span className="inline-flex gap-2">
                          <ConfirmButton small title="Reject this request?" text={`${r.student.name}, ${leaveDates(r)}`} yes="Reject" danger onYes={decide(r, "rejected")}>Reject</ConfirmButton>
                          <ConfirmButton small kind="primary" title="Approve this request?" text={`${r.student.name}, ${leaveDates(r)}. Absences on these dates become excused.`} yes="Approve" onYes={decide(r, "approved")}>Approve</ConfirmButton>
                        </span>
                      ),
                    }
                  : { title: "Decided", cell: (r) => `${dateText(r.resolvedAt)}${r.approver ? `, ${r.approver.name}` : ""}` },
              ]}
            />
          </Card>
        )}
      </Loaded>
    </Page>
  );
}
