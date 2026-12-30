import Link from "next/link";
import { requireUser, type Search } from "../../../lib/web";
import { listRequests, fmtVisit, STATUS_LABEL } from "../../../lib/requests";
import { SearchSelect } from "../../search-select";
import { Status } from "../../ui";

export default async function Requests({ searchParams }: { searchParams: Search }) {
  const u = await requireUser("request.view");
  const q = await searchParams;
  const list = await listRequests(u, { q: q.q, status: q.status, unassigned: !!q.unassigned });
  return (<>
    <h1>Customer requests</h1>
    <form className="card row">
      <label>Reference, name or phone<input name="q" defaultValue={q.q} /></label>
      <SearchSelect label="Status" name="status" defaultValue={q.status ?? ""}
        options={[{ value: "", label: "All" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
      {!u.branch_id && <label className="check"><input type="checkbox" name="unassigned" value="1" defaultChecked={!!q.unassigned} />Unassigned only</label>}
      <button>Search</button>
    </form>
    <div className="card"><table>
      <thead><tr><th>Reference</th><th>Customer</th><th>Type</th><th>Amount</th><th>Branch</th><th>Visit</th><th>Priority</th><th>Status</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.id}>
        <td><Link href={`/panel/requests/${r.id}`}>{r.reference}</Link></td><td>{r.customer_name}</td><td>{r.type}</td><td>{r.amount} {r.currency}</td>
        <td>{r.branch_name ?? "Unassigned"}</td><td>{r.visit_at && fmtVisit(r.visit_at)}</td><td>{r.priority}</td><td><Status s={r.status} /></td>
      </tr>)}</tbody>
    </table>{list.length === 0 && <p className="muted">No requests found.</p>}</div>
  </>);
}
