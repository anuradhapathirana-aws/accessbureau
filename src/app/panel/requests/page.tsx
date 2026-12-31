import Link from "next/link";
import { requireUser, type Search } from "../../../lib/web";
import { listRequests, countRequests, isView, fmtVisit, STATUS_LABEL, LIST_LIMIT, type OrderView } from "../../../lib/requests";
import { SearchSelect } from "../../search-select";
import { Status, when } from "../../ui";

const TABS: [OrderView, string][] = [["open", "Open"], ["review", "To accept"], ["booked", "Accepted"], ["serving", "At the counter"], ["closed", "Closed"], ["all", "All"]];

export default async function Orders({ searchParams }: { searchParams: Search }) {
  const u = await requireUser("request.view");
  const q = await searchParams;
  const status = q.status && Object.hasOwn(STATUS_LABEL, q.status) ? q.status : undefined;
  const searching = !!(q.q?.trim() || status || q.unassigned);
  // A search looks through every order, so a closed one is never missed.
  const view: OrderView = searching ? "all" : isView(q.view) ? q.view : "open";
  const [list, count] = await Promise.all([listRequests(u, { q: q.q, status, unassigned: !!q.unassigned, view }), countRequests(u)]);
  return (<>
    <h1>Orders</h1>
    <nav className="tabs" aria-label="Orders by stage">{TABS.map(([key, label]) =>
      <Link key={key} href={`/panel/requests?view=${key}`} aria-current={!searching && view === key ? "page" : undefined}>{label} <b>{count[key]}</b></Link>)}</nav>
    <form className="card row find">
      <label>Reference, name or phone<input name="q" type="search" defaultValue={q.q} /></label>
      <SearchSelect label="Status" name="status" defaultValue={status ?? ""}
        options={[{ value: "", label: "Any status" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
      {!u.branch_id && <label className="check"><input type="checkbox" name="unassigned" value="1" defaultChecked={!!q.unassigned} />No branch yet</label>}
      <button>Search</button>
    </form>
    {searching && <p className="found">{list.length} found in all orders. <Link href="/panel/requests">Clear search</Link></p>}
    {list.length === 0 ? <div className="card"><p className="muted">{searching ? "No orders match your search." : "No orders here."}</p></div>
    : <div className="card"><table className="orders">
      <thead><tr><th>Order</th><th>Customer</th><th>Currency</th>{!u.branch_id && <th>Branch</th>}<th>Visit</th><th>Status</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.id}>
        <td><Link href={`/panel/requests/${r.id}`}>{r.reference}</Link><small>{when(r.created_at)}</small></td>
        <td>{r.customer_name}<small>{r.customer_phone}</small></td>
        <td><span className={`kind ${r.type}`}>{r.type === "BUY" ? "Buy" : "Sell"}</span> <strong>{r.amount} {r.currency}</strong>
          <small>{[r.quoted_gbp && `£${r.quoted_gbp}`, r.lines > 1 && `${r.lines} currencies in this order`].filter(Boolean).join(" · ")}</small></td>
        {!u.branch_id && <td>{r.branch_name ?? <strong className="none">No branch yet</strong>}</td>}
        <td>{r.visit_at ? fmtVisit(r.visit_at) : <span className="muted">No time chosen</span>}</td>
        <td><Status s={r.status} />
          {view !== "closed" && r.prep !== "NONE" && ["ACCEPTED", "CUSTOMER_CONFIRMED", "RESCHEDULED"].includes(r.status) && <> <span className={`badge p-${r.prep}`}>{r.prep === "READY" ? "Ready" : "Being prepared"}</span></>}
          {r.priority !== "NORMAL" && <> <span className="badge urgent">{r.priority === "URGENT" ? "Urgent" : "High priority"}</span></>}</td>
      </tr>)}</tbody>
    </table></div>}
    {list.length === LIST_LIMIT && <p className="muted">Only the first {LIST_LIMIT} are shown. Search to find others.</p>}
  </>);
}
