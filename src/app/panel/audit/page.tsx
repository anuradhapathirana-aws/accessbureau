import { requireUser } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { when } from "../../ui";

export default async function Audit() {
  const u = await requireUser("audit.view");
  const list = await rows(
    `select a.*, s.name staff, b.name branch from staff_activity_logs a
     left join branch_users s on s.id=a.user_id left join branches b on b.id=a.branch_id
     where ($1::int is null or a.branch_id=$1) order by a.id desc limit 200`, [u.branch_id]);
  const money = await rows(
    `select p.*, t.reference, s.name staff, b.name branch from transaction_payments p
     join exchange_transactions t on t.id=p.transaction_id join branch_users s on s.id=p.confirmed_by join branches b on b.id=t.branch_id
     where ($1::int is null or t.branch_id=$1) order by p.id desc limit 100`, [u.branch_id]);
  return (<>
    <h1>Audit logs</h1>
    <div className="card"><h2>Cash and currency movements</h2><table><tbody>
      {money.map((p) => <tr key={p.id}><td>{when(p.confirmed_at)}</td><td>{p.reference}</td><td>{p.direction === "IN" ? "Received" : "Paid out"}</td><td>{p.amount} {p.currency}</td><td>{p.method}</td><td>{p.staff}</td><td>{p.branch}</td><td>{p.evidence_note}</td></tr>)}
    </tbody></table></div>
    <div className="card"><h2>Staff activity</h2><table><tbody>
      {list.map((a) => <tr key={a.id}><td>{when(a.at)}</td><td>{a.staff ?? "Customer / system"}</td><td>{a.action}</td><td>{a.branch}</td><td><code>{JSON.stringify(a.detail)}</code></td></tr>)}
    </tbody></table></div>
  </>);
}
