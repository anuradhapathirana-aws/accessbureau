import Decimal from "decimal.js";
import { findOrder, fmtVisit, rateNote, trackSteps, CLOSED, STATUS_LABEL } from "../../../lib/requests";
import { confirmAction } from "../../actions";
import { SiteFrame } from "../../chrome";
import { Messages } from "../../ui";
import type { Search } from "../../../lib/web";

export const metadata = { title: "Your Order | Access Bureau" };

export default async function Confirm({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Search }) {
  const { token } = await params;
  const lines = await findOrder(token);
  const r = lines[0];
  const stopped = (x: any) => CLOSED.includes(x.status) && x.status !== "COMPLETED";
  // With several currencies, the order is only as far along as its slowest one.
  const live = lines.filter((x) => !stopped(x));
  const slowest = live.sort((a, b) => trackSteps(a).at - trackSteps(b).at)[0];
  const { steps, at } = slowest ? trackSteps(slowest) : { steps: [], at: 0 };
  const total = live.every((x) => x.quoted_gbp) ? live.reduce((sum, x) => sum.plus(x.quoted_gbp), new Decimal(0)).toFixed(2) : null;
  const open = live.filter((x) => x.status !== "COMPLETED");
  const many = lines.length > 1;
  return (<SiteFrame>
    <main className="narrow"><div className="card">
      <Messages q={await searchParams} />
      {!r ? <p>This link is not valid.</p> : (<>
        <h1>Order {r.reference}</h1>
        {!slowest ? <p><strong>{STATUS_LABEL[r.status]}.</strong> Please call the branch if you have a question.</p>
          : <ol className="track">{steps.map((x, i) => <li key={x} className={i <= at ? "done" : undefined} aria-current={i === at ? "step" : undefined}>{x}</li>)}</ol>}
        <table><tbody>
          {lines.map((x) => <tr key={x.id}><th>{r.type === "BUY" ? "You receive" : "You give us"}</th><td>{x.amount} {x.currency}<br />
            <small>Rate: {Number(Number(x.quoted_rate).toFixed(6))}{x.quoted_gbp && ` · £${x.quoted_gbp}`}{many && ` · ${stopped(x) ? STATUS_LABEL[x.status] : trackSteps(x).steps[trackSteps(x).at]}`}</small></td></tr>)}
          {slowest && total && <tr><th>{r.type === "BUY" ? "You pay" : "We pay you"}</th><td><strong>£{total}</strong></td></tr>}
          <tr><th>Branch</th><td>{r.branch_name ? <>{r.branch_name}<br />{r.branch_address}<br /><a href={`tel:${r.branch_phone.replace(/\s/g, "")}`}>{r.branch_phone}</a></> : "To be assigned"}</td></tr>
          <tr><th>Visit</th><td>{r.visit_at ? fmtVisit(r.visit_at) : "Any time during opening hours"}</td></tr>
        </tbody></table>
        {[...new Set(open.map((x) => rateNote(x)))].map((note) => <p key={note}>{many && <strong>{open.filter((x) => rateNote(x) === note).map((x) => x.currency).join(", ")}: </strong>}{note}</p>)}
        {open.some((x) => !x.accepted_at) && <p className="muted">Please wait for the branch to confirm your order before you visit. We will email you.</p>}
        {open.some((x) => x.accepted_at && ["ACCEPTED", "RESCHEDULED"].includes(x.status)) &&
          <form action={confirmAction}><input type="hidden" name="token" value={token} /><button className="big">Confirm my visit</button></form>}
      </>)}
    </div></main>
  </SiteFrame>);
}
