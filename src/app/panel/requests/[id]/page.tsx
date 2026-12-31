import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, type Search } from "../../../../lib/web";
import { can, isHeadOffice } from "../../../../lib/auth";
import { getRequest, fmtVisit, UNREVIEWED, BOOKED, CLOSED, STATUS_LABEL, trackSteps } from "../../../../lib/requests";
import { legs } from "../../../../lib/transactions";
import { rateFor } from "../../../../lib/rates";
import { rows, one } from "../../../../lib/db";
import { grouped } from "../../../../lib/pricing";
import { AppError } from "../../../../lib/errors";
import { requestAction } from "../../../actions";
import { SearchSelect } from "../../../search-select";
import { Messages, Status, when } from "../../../ui";
import { Flag, Initials } from "../../order-bits";

const methodSelect = (label: string, value = "CASH") => <SearchSelect label={label} name="method" defaultValue={value}
  options={[{ value: "CASH", label: "Cash" }, { value: "CARD", label: "Card" }, { value: "BANK_TRANSFER", label: "Bank transfer" }]} />;

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const u = await requireUser("request.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const r = await getRequest(u, id).catch((e) => { if (e instanceof AppError) notFound(); throw e; });
  const history = await rows(
    `select h.*, s.name staff, b.name branch from request_status_history h
     left join branch_users s on s.id=h.staff_id left join branches b on b.id=h.branch_id
     where h.request_id=$1 and ($2::int is null or h.branch_id=$2) order by h.id`, [id, u.branch_id]);
  const txs = await rows(
    `select t.*, s.name staff from exchange_transactions t join branch_users s on s.id=t.staff_id
     where t.request_id=$1 and ($2::int is null or t.branch_id=$2) order by t.id`, [id, u.branch_id]);
  const t = txs.find((x) => x.state === "OPEN");
  const paid = t ? (await rows("select direction from transaction_payments where transaction_id=$1", [t.id])).map((p) => p.direction) : [];
  const rate = r.status === "VERIFICATION" ? await rateFor(r) : null;
  const visit = await one("select * from customer_visit_records where request_id=$1", [id]);

  const others = await rows(
    "select id, reference, currency, amount, status from customer_requests where lead_id=$1 and id<>$2 and ($3::int is null or branch_id=$3) order by id", [r.lead_id, id, u.branch_id]);

  const manage = can(u, "request.manage") && !!r.branch_id;
  const process = can(u, "request.process") && !!r.branch_id;
  const Form = ({ op, children }: { op: string; children: React.ReactNode }) => (
    <form action={requestAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="op" value={op} />{children}</form>);
  const Reason = ({ op, label, danger }: { op: string; label: string; danger?: boolean }) => (
    <details><summary>{label}</summary><Form op={op}><label>Message or reason<textarea name="message" required /></label><button className={danger ? "danger" : ""}>{label}</button></Form></details>);
  const l = t ? legs(t) : null;

  const { steps, at } = trackSteps(r);
  // Once a transaction exists its figures are the real ones: the rate or amount can differ from the quote.
  const deal = t ?? txs.find((x) => x.state === "COMPLETED" && !x.reverses_id && !txs.some((y) => y.reverses_id === x.id));
  const total = deal?.gbp_amount ?? r.quoted_gbp;

  return (<>
    <Link className="backlink" href="/panel/requests">← All orders</Link>
    <section className="ohead">
      <div className="what">
        <div className="tags"><h1>{r.reference}</h1><Status s={r.status} />
          {r.prep !== "NONE" && !CLOSED.includes(r.status) && <span className={`badge p-${r.prep}`}>{r.prep === "READY" ? "Ready to collect" : "Being prepared"}</span>}
          {r.priority !== "NORMAL" && <span className="badge urgent">{r.priority === "URGENT" ? "Urgent" : "High priority"}</span>}</div>
        <p className="osum"><Flag code={r.currency} /><span>{r.type === "BUY" ? "Customer buys" : "Customer sells"} <strong>{grouped(deal?.foreign_amount ?? r.amount)} {r.currency}</strong></span></p>
      </div>
      {total && <p className="total">{!deal ? "Quoted total" : r.type === "BUY" ? "Customer pays" : "Customer receives"}<strong>£{grouped(total)}</strong></p>}
      {(!CLOSED.includes(r.status) || r.status === "COMPLETED") && <ol className="steps" aria-label="Order progress">{steps.map((x, i) =>
        <li key={x} className={i <= at ? "done" : undefined} aria-current={i === at ? "step" : undefined}><i aria-hidden="true">{i < at || r.status === "COMPLETED" ? "✓" : i + 1}</i>{x}</li>)}</ol>}
    </section>
    <Messages q={await searchParams} />

    <div className="ocols">
    <div>
    {others.length > 0 && <div className="card"><h2>Other currencies in this order</h2>
      {others.map((o) => <p className="line" key={o.id}><Link href={`/panel/requests/${o.id}`}>{o.reference}</Link> {o.amount} {o.currency} <Status s={o.status} /></p>)}
      <p className="muted">Handle each currency in turn.</p></div>}

    {(!CLOSED.includes(r.status) || r.status === "NO_SHOW") && <div className="card next"><h2>Next step</h2>
      {manage && UNREVIEWED.includes(r.status) && !r.accepted_at && <Form op="accept"><button className="big">Accept order</button></Form>}
      {manage && r.type === "BUY" && BOOKED.includes(r.status) && r.accepted_at && r.prep !== "READY" && <div className="row">
        {r.prep === "NONE" && <Form op="prep"><input type="hidden" name="prep" value="PREPARING" /><button>Mark as being prepared</button></Form>}
        <Form op="prep"><input type="hidden" name="prep" value="READY" /><button>Ready to collect: email customer</button></Form></div>}
      {process && BOOKED.includes(r.status) && r.accepted_at && <Form op="arrive"><button className="big">MARK CUSTOMER ARRIVED</button></Form>}
      {process && r.status === "CUSTOMER_ARRIVED" && <Form op="verify">
        <div className="row"><SearchSelect label="ID type" name="idType" options={["Passport", "Driving licence", "National ID card"].map((x) => ({ value: x, label: x }))} />
          <label>Last 4 characters of ID number<input name="last4" required maxLength={4} /></label></div>
        <label className="check"><input type="checkbox" name="checked" required />I have checked the customer&apos;s details and identification</label>
        <button className="big">Record verification</button></Form>}
      {process && rate && <Form op="start">
        <p>{rate.locked ? "Guaranteed rate" : "Current rate"}: <strong>{rate.rate}</strong> {r.currency} per £1. Quoted when ordered: {r.quoted_rate}.</p>
        {rate.stale && <p className="msg error" role="alert">Automatic rates have not updated for over 24 hours. Ask Head Office to check the rate before you continue.</p>}
        <input type="hidden" name="shownRate" value={rate.rate} />
        <div className="row">
          <label>Actual amount ({r.currency})<input name="amount" defaultValue={r.amount} required /></label>
          <label>Fee (£)<input name="fee" defaultValue="0" /></label>
          {methodSelect("Payment method for the £ side")}
          {can(u, "rate.override") && <label>Override rate (optional)<input name="overrideRate" /></label>}
        </div>
        <label>Internal notes<textarea name="notes" /></label>
        {(rate.rate !== r.quoted_rate || can(u, "rate.override")) && <label className="check"><input type="checkbox" name="agreed" />The customer has been told the new rate and agrees to it</label>}
        <button className="big">START TRANSACTION</button></Form>}
      {process && t && l && <>
        <p><strong>{t.reference}</strong>: rate {t.rate}, fee £{t.fee_gbp}, company margin £{t.margin_gbp}. {t.type === "BUY" ? "Customer pays" : "Customer receives"} <strong>£{t.gbp_amount}</strong> for {t.foreign_amount} {t.currency}.</p>
        {(["IN", "OUT"] as const).map((dir) => {
          const title = dir === "IN" ? `Received from customer: ${l.IN.amount} ${l.IN.currency}` : `Given to customer: ${l.OUT.amount} ${l.OUT.currency}`;
          if (paid.includes(dir)) return <p key={dir}>✅ {title}</p>;
          if (dir === "OUT" && !paid.includes("IN")) return <p key={dir} className="muted">⬜ {title}</p>;
          return <Form op="pay" key={dir}><h2>{title}</h2>
            <input type="hidden" name="direction" value={dir} />
            <div className="row"><label>Amount counted<input name="amount" required inputMode="decimal" /></label>
              {l[dir].currency === "GBP" ? methodSelect("Method", t.payment_method) : <input type="hidden" name="method" value="CASH" />}
              <label>Transaction reference (if any)<input name="externalRef" /></label>
              <label>Payment evidence note<input name="evidence" /></label></div>
            <label className="check"><input type="checkbox" name="confirmed" required />I confirm this has physically happened</label>
            <button>Confirm {dir === "IN" ? "receipt" : "handover"}</button></Form>;
        })}
        {r.status === "PROCESSING" && t.type === "BUY" && <Reason op="paymentEmail" label="Payment pending: email instructions" />}
        {paid.length === 2 && <Form op="complete"><h2>Confirm before completing</h2><table><tbody>
          {[["Customer", r.customer_name], ["Reference", r.reference], ["Type", t.type], ["Currency", t.currency],
            ["Received", `${l.IN.amount} ${l.IN.currency}`], ["Issued or paid", `${l.OUT.amount} ${l.OUT.currency}`],
            ["Final rate", t.rate], ["Fees", `£${t.fee_gbp}`], ["Branch", r.branch_name], ["Staff", u.name]].map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
        </tbody></table><label className="check"><input type="checkbox" name="confirmed" required />The details above are correct</label>
          <button className="big">MARK AS COMPLETED</button></Form>}
        {paid.length < 2 && <Reason op="void" label="Cancel this transaction" danger />}
      </>}
      {manage && <div className="others"><h3>Other actions</h3>
        {r.accepted_at && ["ACCEPTED", "RESCHEDULED"].includes(r.status) && <Form op="confirm"><button>Customer confirmed by phone</button></Form>}
        {[...UNREVIEWED, ...BOOKED, "NO_SHOW"].includes(r.status) && <details><summary>Reschedule visit</summary><Form op="reschedule">
          <div className="row"><label>Date<input type="date" name="date" required /></label><label>Time<input type="time" name="time" required /></label></div>
          <label>Note to customer<textarea name="message" /></label><button>Reschedule</button></Form></details>}
        {UNREVIEWED.includes(r.status) && !r.accepted_at && <><Reason op="info" label="Ask for more information" /><Reason op="reject" label="Reject order" danger /></>}
        {[...UNREVIEWED, ...BOOKED, "CUSTOMER_ARRIVED", "VERIFICATION"].includes(r.status) && <Reason op="cancel" label="Cancel order" danger />}
        {BOOKED.includes(r.status) && r.accepted_at && <Form op="noshow"><button className="danger">Mark as no-show</button></Form>}
        <Reason op="contact" label="Contact customer" />
      </div>}
      {!r.branch_id && <p>Assign this order to a branch before it can be handled.</p>}
    </div>}

    {txs.length > 0 && <div className="card"><h2>Transactions</h2><table><tbody>
      {txs.map((x) => <tr key={x.id}><td>{x.reference}</td><td>{x.state}{x.reverses_id ? " (reversal)" : ""}</td><td>{x.foreign_amount} {x.currency} / £{x.gbp_amount}</td><td>{x.staff}</td><td>
        {x.state === "COMPLETED" && !x.reverses_id && !txs.some((y) => y.reverses_id === x.id) && can(u, "transaction.reverse") &&
          <details><summary>Reverse</summary><Form op="reverse"><input type="hidden" name="txId" value={x.id} /><label>Reason<input name="message" required /></label><button className="danger">Reverse transaction</button></Form></details>}
      </td></tr>)}
    </tbody></table></div>}

    <div className="card"><h2>History</h2><table>
      <thead><tr><th>When</th><th>From</th><th>To</th><th>Staff</th><th>Branch</th><th>Comment</th></tr></thead>
      <tbody>{history.map((h) => <tr key={h.id}><td>{when(h.at)}</td><td>{h.previous_status && STATUS_LABEL[h.previous_status]}</td><td>{STATUS_LABEL[h.new_status]}</td><td>{h.staff ?? "Customer"}</td><td>{h.branch}</td><td>{h.comment}</td></tr>)}</tbody>
    </table></div>
    </div>

    <aside>
    <div className="card"><h2>Customer</h2><p className="person"><Initials name={r.customer_name} /><strong>{r.customer_name}</strong></p><dl>
      <dt>Phone</dt><dd><a href={`tel:${r.customer_phone.replace(/[^+\d]/g, "")}`}>{r.customer_phone}</a></dd>
      <dt>Email</dt><dd><a href={`mailto:${r.customer_email}`}>{r.customer_email}</a></dd>
      {r.notes && <><dt>Notes from the customer</dt><dd className="pre">{r.notes}</dd></>}
      {visit && <><dt>Visit record</dt><dd>Arrived {when(visit.arrived_at)}{visit.id_type && ` · ${visit.id_type} ending ${visit.id_last4}`}</dd></>}
    </dl></div>
    <div className="card"><h2>Order</h2><dl>
      <dt>Received</dt><dd>{when(r.created_at)}</dd>
      <dt>Ordered</dt><dd>{grouped(r.amount)} {r.currency}{r.quoted_gbp && ` for £${grouped(r.quoted_gbp)}`}</dd>
      <dt>Quoted rate</dt><dd>{r.quoted_rate} {r.currency} per £1</dd>
      <dt>Rate guarantee</dt><dd>{r.rate_expires_at ? `${r.rate_locked ? "Until" : "Ended"} ${when(r.rate_expires_at)}` : "None"}</dd>
      <dt>Branch</dt><dd>{r.branch_name ?? "Unassigned"}</dd>
      <dt>Visit</dt><dd>{r.visit_at ? fmtVisit(r.visit_at) : "No time chosen"}</dd>
      <dt>Accepted</dt><dd>{r.accepted_at ? when(r.accepted_at) : "Not yet"}</dd>
    </dl></div>
    {(can(u, "request.assign_staff") || (isHeadOffice(u) && can(u, "request.route"))) && !CLOSED.includes(r.status) && <div className="card"><h2>Management</h2>
      {isHeadOffice(u) && can(u, "request.route") && <>
        <Form op="assignBranch"><div className="row"><SearchSelect label="Assign or transfer to" name="branchId"
          options={(await rows("select id,name from branches where active and id is distinct from $1 order by code", [r.branch_id])).map((b) => ({ value: String(b.id), label: b.name }))} /><label>Reason<input name="message" /></label><button>Move</button></div></Form>
        <Form op="priority"><div className="row"><SearchSelect label="Priority" name="priority" defaultValue={r.priority} options={["NORMAL", "HIGH", "URGENT"].map((x) => ({ value: x, label: x }))} /><button>Set</button></div></Form>
      </>}
      {can(u, "request.assign_staff") && r.branch_id && <Form op="assignStaff"><div className="row"><SearchSelect label="Assigned staff" name="staffId" defaultValue={String(r.assigned_staff_id ?? "")}
        options={[{ value: "", label: "Anyone at the branch" }, ...(await rows("select id,name from branch_users where branch_id=$1 and active order by name", [r.branch_id])).map((s) => ({ value: String(s.id), label: s.name }))]} /><button>Assign</button></div></Form>}
    </div>}

    </aside>
    </div>
  </>);
}
