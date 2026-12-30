import { requireUser, type Search } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { listUsers, manageableRoles } from "../../../lib/admin";
import { userAction, hoPermissionsAction } from "../../actions";
import { SearchSelect } from "../../search-select";
import { Messages } from "../../ui";

const HO_OPTIONS = ["request.route", "request.manage", "request.process", "reports.view", "branches.manage", "users.manage", "rates.manage", "emails.manage", "audit.view"];

export default async function Staff({ searchParams }: { searchParams: Search }) {
  const u = await requireUser("users.manage");
  const users = await listUsers(u);
  const roles = await rows("select key,name from branch_roles");
  const allowed = manageableRoles(u);
  const branches = u.branch_id ? [] : await rows("select id,name from branches order by code");
  const ho = u.role === "SUPER_ADMIN" ? (await rows("select permission from role_permissions where role='HO_ADMIN'")).map((x) => x.permission) : null;
  const roleName = (k: string) => roles.find((r) => r.key === k)?.name;
  return (<>
    <h1>Staff accounts</h1><Messages q={await searchParams} />
    <div className="card"><table>
      <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Branch</th><th /></tr></thead>
      <tbody>{users.map((x) => <tr key={x.id}><td>{x.name}{x.active ? "" : " (inactive)"}</td><td>{x.email}</td><td>{roleName(x.role)}</td><td>{x.branch_name ?? "Head Office"}</td><td>
        {allowed.includes(x.role) && <details><summary>Manage</summary>
          <form action={userAction}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="op" value="reset" />
            <label>New password<input type="password" name="password" minLength={10} required /></label><button>Reset password</button></form>
          {x.id !== u.id && <form action={userAction}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="op" value={x.active ? "deactivate" : "activate"} /><button className="danger">{x.active ? "Deactivate" : "Activate"}</button></form>}
        </details>}
      </td></tr>)}</tbody>
    </table></div>
    <div className="card"><h2>New account</h2><form action={userAction}>
      <input type="hidden" name="op" value="create" />
      <div className="row"><label>Name<input name="name" required /></label><label>Email<input type="email" name="email" required /></label></div>
      <div className="row"><label>Password<input type="password" name="password" minLength={10} required autoComplete="new-password" /></label>
        <SearchSelect label="Role" name="role" defaultValue="BRANCH_STAFF" options={allowed.map((k) => ({ value: k, label: roleName(k) ?? k }))} />
        {!u.branch_id && <SearchSelect label="Branch (branch roles only)" name="branchId" options={branches.map((b) => ({ value: String(b.id), label: b.name }))} />}</div>
      <button>Create account</button>
    </form></div>
    {ho && <div className="card"><h2>What Head Office Administrators can do</h2><form action={hoPermissionsAction}>
      {HO_OPTIONS.map((p) => <label className="check" key={p}><input type="checkbox" name="permission" value={p} defaultChecked={ho.includes(p)} />{p}</label>)}
      <button>Save permissions</button></form></div>}
  </>);
}
