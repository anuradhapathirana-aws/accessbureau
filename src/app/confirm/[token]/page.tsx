import { findByToken, fmtVisit, STATUS_LABEL } from "../../../lib/requests";
import { confirmAction } from "../../actions";
import { Messages } from "../../ui";
import type { Search } from "../../../lib/web";

export default async function Confirm({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Search }) {
  const { token } = await params;
  const r = await findByToken(token);
  return (<>
    <header><a className="brand" href="/">Access Bureau</a></header>
    <main className="narrow"><div className="card">
      <Messages q={await searchParams} />
      {!r ? <p>This link is not valid.</p> : (<>
        <h1>{r.reference}</h1>
        <p>{r.branch_name}, {r.branch_address}<br />{r.visit_at && fmtVisit(r.visit_at)}<br />Status: {STATUS_LABEL[r.status]}</p>
        {r.accepted_at && ["ACCEPTED", "RESCHEDULED"].includes(r.status) &&
          <form action={confirmAction}><input type="hidden" name="token" value={token} /><button className="big">Confirm my visit</button></form>}
      </>)}
    </div></main>
  </>);
}
