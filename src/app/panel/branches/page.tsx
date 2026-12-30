import { requireUser, type Search } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { branchAction } from "../../actions";
import { SearchSelect } from "../../search-select";
import { Messages } from "../../ui";

export default async function Branches({ searchParams }: { searchParams: Search }) {
  await requireUser("branches.manage");
  const branches = await rows("select * from branches order by code");
  const managers = await rows("select id,name,branch_id from branch_users where role='BRANCH_MANAGER' and active");
  const Form = ({ b }: { b?: any }) => (
    <form action={branchAction}>
      {b && <input type="hidden" name="id" value={b.id} />}
      <div className="row"><label>Branch ID<input name="code" defaultValue={b?.code} required /></label><label>Name<input name="name" defaultValue={b?.name} required /></label></div>
      <label>Address<input name="address" defaultValue={b?.address} required /></label>
      <div className="row"><label>Phone<input name="phone" defaultValue={b?.phone} required /></label><label>Email<input type="email" name="email" defaultValue={b?.email} required /></label><label>Opening hours<input name="hours" defaultValue={b?.opening_hours} /></label></div>
      <div className="row"><label>Map latitude (optional)<input name="latitude" defaultValue={b?.latitude ?? ""} placeholder="51.523350" /></label><label>Map longitude (optional)<input name="longitude" defaultValue={b?.longitude ?? ""} placeholder="-0.077440" /></label></div>
      {b && <SearchSelect label="Manager" name="managerId" defaultValue={String(b.manager_id ?? "")}
        options={[{ value: "", label: "None" }, ...managers.filter((m) => m.branch_id === b.id).map((m) => ({ value: String(m.id), label: m.name }))]} />}
      <label className="check"><input type="checkbox" name="active" defaultChecked={b?.active ?? true} />Active</label>
      <button>{b ? "Save" : "Create branch"}</button>
    </form>);
  return (<>
    <h1>Branches</h1><Messages q={await searchParams} />
    {branches.map((b) => <div className="card" key={b.id}><details><summary>{b.code} - {b.name}{b.active ? "" : " (inactive)"}</summary><Form b={b} /></details></div>)}
    <div className="card"><h2>New branch</h2><Form /></div>
  </>);
}
