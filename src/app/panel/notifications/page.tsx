import { requireUser } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { notificationAction } from "../../actions";
import { when } from "../../ui";

export default async function Notifications() {
  const u = await requireUser();
  const list = await rows(
    `select n.*, b.name branch, r.reference, c.name customer from system_notifications n
     left join branches b on b.id=n.branch_id left join customer_requests r on r.id=n.request_id
     left join customers c on c.id=r.customer_id
     where n.user_id=$1 and ($2::int is null or n.branch_id is null or n.branch_id=$2) order by n.id desc limit 100`,
    [u.id, u.branch_id]);
  return (<>
    <h1>Notifications</h1>
    <form action={notificationAction}><button>Mark all as read</button></form><br />
    <div className="card"><table><tbody>
      {list.map((n) => <tr key={n.id} style={{ fontWeight: n.read_at ? 400 : 700 }}>
        <td>{when(n.created_at)}</td><td>{n.title}</td><td>{n.customer}</td><td>{n.reference}</td><td>{n.branch}</td>
        <td><form action={notificationAction} className="row">
          <input type="hidden" name="id" value={n.id} />
          {n.request_id && <button name="open" value="1">Open</button>}
          {!n.read_at && <button>Mark read</button>}
        </form></td></tr>)}
    </tbody></table>{list.length === 0 && <p className="muted">No notifications.</p>}</div>
  </>);
}
