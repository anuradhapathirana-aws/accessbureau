import Link from "next/link";
import { requireUser } from "../../lib/web";
import { can } from "../../lib/auth";
import { one } from "../../lib/db";
import { logoutAction } from "../actions";

export default async function Panel({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const { n } = await one("select count(*)::int n from system_notifications where user_id=$1 and read_at is null", [u.id]);
  return (<>
    <header>
      <Link className="brand" href="/panel">Access Bureau · {u.branch_id ? "Branch" : "Head Office"}</Link>
      <Link href="/panel">Dashboard</Link>
      <Link href="/panel/requests">Requests</Link>
      <Link href="/panel/notifications">🔔 {n > 0 ? n : ""} Notifications</Link>
      {can(u, "branches.manage") && <Link href="/panel/branches">Branches</Link>}
      {can(u, "users.manage") && <Link href="/panel/staff">Staff</Link>}
      {can(u, "rates.manage") && <Link href="/panel/rates">Rates</Link>}
      {can(u, "emails.manage") && <Link href="/panel/emails">Emails</Link>}
      {can(u, "audit.view") && <Link href="/panel/audit">Audit</Link>}
      <span>{u.name}</span>
      <form action={logoutAction}><button>Sign out</button></form>
    </header>
    <main>{children}</main>
  </>);
}
