import Link from "next/link";
import { requireUser, type Search } from "../../../lib/web";
import { listRequests, countRequests, isView, fmtVisit, STATUS_LABEL, LIST_LIMIT, type OrderView } from "../../../lib/requests";
import { grouped } from "../../../lib/pricing";
import { SearchSelect } from "../../search-select";
import { Status, when } from "../../ui";
import { Flag, Initials, StageIcon } from "../order-bits";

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
    <div className="head"><h1>Orders</h1><p>{count.review > 0 ? <><strong>{count.review}</strong> waiting to be accepted</> : "Nothing is waiting to be accepted"}</p></div>
    <nav className="stages" aria-label="Orders by stage">{TABS.map(([key, label]) =>
      <Link key={key} className={key} href={`/panel/requests?view=${key}`} aria-current={!searching && view === key ? "page" : undefined}>
        <StageIcon view={key} /><b>{count[key]}</b><span>{label}</span></Link>)}</nav>
    <div className="card sheet">
    <form className="row find">
      <label>Reference, name or phone<input name="q" type="search" placeholder="AB-REQ-2026-00001, Smith or 07700" defaultValue={q.q} /></label>
      <SearchSelect label="Status" name="status" defaultValue={status ?? ""}
        options={[{ value: "", label: "Any status" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
      {!u.branch_id && <label className="check"><input type="checkbox" name="unassigned" value="1" defaultChecked={!!q.unassigned} />No branch yet</label>}
      <button>Search</button>
    </form>
    {searching && <p className="found">{list.length} found in all orders. <Link href="/panel/requests">Clear search</Link></p>}
    {list.length === 0 ? <p className="nothing">{searching ? "No orders match your search." : "No orders at this stage."}</p>
    : <div className="list" tabIndex={0} role="region" aria-label="Orders list"><table className="orders">
      <thead><tr><th>Order</th><th>Received</th><th>Customer</th><th>Phone</th><th className="num">Amount</th><th className="num">Total</th>{!u.branch_id && <th>Branch</th>}<th>Visit</th><th>Status</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.id}>
        <td className="ref"><Link href={`/panel/requests/${r.id}`}>{r.reference}</Link>{r.lines > 1 && <small>{r.lines} currencies in this order</small>}</td>
        <td className="rec">{when(r.created_at)}</td>
        <td className="cust"><Initials name={r.customer_name} />{r.customer_name}</td>
        <td className="tel">{r.customer_phone}</td>
        <td className="amt num"><span className={`kind ${r.type}`}>{r.type === "BUY" ? "Buy" : "Sell"}</span> <strong>{grouped(r.amount)} {r.currency}</strong><Flag code={r.currency} /></td>
        <td className="gbp num">{r.quoted_gbp && `£${grouped(r.quoted_gbp)}`}</td>
        {!u.branch_id && <td className="br">{r.branch_name ?? <strong className="none">No branch yet</strong>}</td>}
        <td className="vis">{r.visit_at ? fmtVisit(r.visit_at) : <span className="muted">Not chosen</span>}</td>
        <td className="st"><Status s={r.status} />
          {r.prep !== "NONE" && ["ACCEPTED", "CUSTOMER_CONFIRMED", "RESCHEDULED"].includes(r.status) && <> <span className={`badge p-${r.prep}`}>{r.prep === "READY" ? "Ready" : "Being prepared"}</span></>}
          {r.priority !== "NORMAL" && <> <span className="badge urgent">{r.priority === "URGENT" ? "Urgent" : "High priority"}</span></>}</td>
      </tr>)}</tbody>
    </table></div>}
    </div>
    {list.length === LIST_LIMIT && <p className="muted">Only the first {LIST_LIMIT} are shown. Search to find others.</p>}
  </>);
}
