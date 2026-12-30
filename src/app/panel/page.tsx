import Link from "next/link";
import { requireUser } from "../../lib/web";
import { dashboard } from "../../lib/dashboard";
import { one, rows } from "../../lib/db";
import { listRequests, fmtVisit, CLOSED } from "../../lib/requests";
import { Status } from "../ui";

export default async function Dashboard() {
  const u = await requireUser();
  const d = await dashboard(u);
  const branch = u.branch_id ? await one("select b.*, m.name manager from branches b left join branch_users m on m.id=b.manager_id where b.id=$1", [u.branch_id]) : null;
  const open = (await listRequests(u)).filter((r) => !CLOSED.includes(r.status)).slice(0, 15);
  const sync = u.branch_id ? null : await rows("select ok,detail,at from rate_sync_log order by id desc limit 1");
  const stats = (o: object) => <div className="grid">{Object.entries(o).map(([k, v]) => <div className="stat" key={k}>{k}<b>{String(v)}</b></div>)}</div>;
  return (<>
    <h1>{branch ? `${branch.name} (Branch ${branch.code})` : "Business overview"}</h1>
    {branch && <p className="muted">Manager: {branch.manager ?? "not assigned"}</p>}
    {stats(d.counts!)}
    {d.today && <><h2>Today's money</h2>{stats(d.today)}</>}
    {d.currencies.length > 0 && <div className="card"><h2>Foreign currency today</h2><table>
      <thead><tr><th>Currency</th><th>Received</th><th>Issued</th></tr></thead>
      <tbody>{d.currencies.map((c) => <tr key={c.currency}><td>{c.currency}</td><td>{c.received}</td><td>{c.issued}</td></tr>)}</tbody></table></div>}
    {d.branches.length > 0 && <div className="card"><h2>Branch performance (all time)</h2><table>
      <thead><tr><th>ID</th><th>Branch</th><th>Active</th><th>Requests</th><th>Completed</th>{d.today && <><th>Value £</th><th>Margin £</th></>}</tr></thead>
      <tbody>{d.branches.map((b) => <tr key={b.code}><td>{b.code}</td><td>{b.name}</td><td>{b.active ? "Yes" : "No"}</td><td>{b.requests}</td><td>{b.completed}</td>{d.today && <><td>{b.value}</td><td>{b.margin}</td></>}</tr>)}</tbody></table></div>}
    {sync && <p className="muted">Last rate sync: {sync[0] ? `${sync[0].ok ? "OK" : "FAILED"} - ${sync[0].detail}` : "never run"}</p>}
    <div className="card"><h2>Open requests</h2>{open.length === 0 ? <p className="muted">Nothing waiting.</p> : <table><tbody>
      {open.map((r) => <tr key={r.id}><td><Link href={`/panel/requests/${r.id}`}>{r.reference}</Link></td><td>{r.customer_name}</td><td>{r.branch_name ?? "Unassigned"}</td><td>{r.visit_at && fmtVisit(r.visit_at)}</td><td><Status s={r.status} /></td></tr>)}
    </tbody></table>}</div>
  </>);
}
