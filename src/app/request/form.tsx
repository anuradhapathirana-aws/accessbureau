"use client";
import { startTransition, useActionState, useState } from "react";
import Decimal from "decimal.js";
import type { Rate } from "../../lib/public";
import { foreignFor, gbpFor, grouped, type TxType } from "../../lib/pricing";
import { slotsFor, type Hours } from "../../lib/hours";
import type { OrderSettings } from "../../lib/settings";
import { flagClass, SITE } from "../../lib/site";
import { SearchSelect } from "../search-select";
import { submitAction } from "../actions";

export interface FormBranch { id: number; name: string; hours: Hours | null }
interface Props {
  type: TxType; rates: Rate[]; branches: FormBranch[]; settings: OrderSettings; maxLines: number;
  now: string; maxDate: string; // UK time, "YYYY-MM-DD HH:MM"
  start: { currency?: string; amount?: string; branch?: string };
}
interface Line { currency: string; amount: string }

const days = (h: number) => (h % 24 ? `${h} hour` : `${h / 24} Day`);
const STEPS = ["Place Order", "Fill Your Details", "Confirm Order"];

export function OrderForm({ type, rates, branches, settings, maxLines, now, maxDate, start }: Props) {
  const buying = type === "BUY";
  const rateOf = (code: string) => { const r = rates.find((x) => x.code === code); return r ? (buying ? r.buy : r.sell) : ""; };
  const [state, send, sending] = useActionState(submitAction, { error: "" });
  const [step, setStep] = useState(0);
  const [lines, setLines] = useState<Line[]>(() =>
    start.currency && start.amount && gbpFor(start.amount, rateOf(start.currency) || "1") && rateOf(start.currency)
      ? [{ currency: start.currency, amount: new Decimal(start.amount).toFixed(2) }] : []);
  const [adding, setAdding] = useState(lines.length === 0);
  const [code, setCode] = useState(lines.length === 0 && rateOf(start.currency ?? "") ? start.currency! : "");
  // Whichever box was typed in last is kept; the other is calculated from it.
  const [entry, setEntry] = useState<{ box: "gbp" | "fx"; value: string }>({ box: "fx", value: "" });
  const [branchId, setBranchId] = useState(branches.some((b) => String(b.id) === start.branch) ? start.branch! : "");
  const [f, setF] = useState({ name: "", email: "", phone: "", notes: "", website: "", date: "", time: "" });
  const [problem, setProblem] = useState("");

  const rate = rateOf(code);
  const fx = !rate ? "" : entry.box === "fx" ? entry.value : foreignFor(entry.value, rate);
  const gbp = !rate ? "" : entry.box === "gbp" ? entry.value : gbpFor(entry.value, rate);
  const total = lines.reduce((sum, l) => sum.plus(gbpFor(l.amount, rateOf(l.currency)) || 0), new Decimal(0));
  const branch = branches.find((b) => String(b.id) === branchId);
  const slots = branch?.hours && /^\d{4}-\d{2}-\d{2}$/.test(f.date) ? slotsFor(branch.hours, f.date).filter((t) => `${f.date} ${t}` > now) : [];
  const lock = buying ? (settings.buyReady > 0 ? settings.buyMax : 0) : settings.sell;
  const wallClock = (t: string) => Date.parse(`${t.replace(" ", "T")}:00Z`); // both sides are UK time
  const afterLock = lock > 0 && !!f.date && !!f.time && wallClock(`${f.date} ${f.time}`) > wallClock(now) + lock * 3600_000;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  /** The lines with what is typed in the "Add" row included, or null after showing what is wrong. */
  function withEntry(): Line[] | null {
    if (!rate) { setProblem("Please select a currency."); return null; }
    if (!gbpFor(fx, rate)) { setProblem("Please enter the amount."); return null; }
    const old = lines.find((l) => l.currency === code);
    if (!old && lines.length >= maxLines) { setProblem(`You can order up to ${maxLines} currencies at a time.`); return null; }
    const next = old ? lines.map((l) => l === old ? { ...l, amount: new Decimal(l.amount).plus(fx).toFixed(2) } : l)
      : [...lines, { currency: code, amount: new Decimal(fx).toFixed(2) }];
    setLines(next); setCode(""); setEntry({ box: "fx", value: "" }); setAdding(false); setProblem("");
    return next;
  }
  function toDetails() {
    const all = adding && (code || entry.value) ? withEntry() : lines;
    if (!all) return;
    const sum = all.reduce((t, l) => t.plus(gbpFor(l.amount, rateOf(l.currency)) || 0), new Decimal(0));
    if (!branch) return setProblem("Please select a branch.");
    if (!all.length) return setProblem("Please add a currency to your order.");
    if (sum.lt(settings.minOrder)) return setProblem(`The minimum online order is £${settings.minOrder}.`);
    setProblem(""); setStep(1);
  }
  function submit() {
    const data = new FormData();
    for (const [k, v] of Object.entries({ ...f, type, branchId })) data.set(k, v);
    data.set("lines", JSON.stringify(lines.map((l) => ({ ...l, shownRate: rateOf(l.currency) }))));
    startTransition(() => send(data));
  }

  const summary = (edit: boolean) => (<>
    <h2>Order Summary</h2>
    {lines.length === 0 ? <p className="empty">Your order is empty. Add a currency below.</p> :
      <div className="lines" role="table" aria-label="Order summary">{lines.map((l) => <div role="row" key={l.currency}>
        <span role="cell"><span className={`${flagClass(l.currency).replace("fis ", "")} flag`} role="img" aria-label={l.currency} /></span>
        <span role="cell">{grouped(l.amount)} {l.currency}</span>
        <span role="cell">Rate: {Number(rateOf(l.currency)).toFixed(6)}</span>
        <span role="cell">{grouped(gbpFor(l.amount, rateOf(l.currency)) || 0)} GBP</span>
        <span role="cell">{edit && lines.length > 1 && <button type="button" className="x" aria-label={`Remove ${l.currency}`} onClick={() => setLines(lines.filter((x) => x !== l))}>✕</button>}</span>
      </div>)}</div>}
    <p className="sum" aria-live="polite">Total : &nbsp;{grouped(total)} GBP</p>
  </>);

  if (!rates.length) return <p>Online ordering is not available right now. Please call your nearest branch.</p>;
  return (
    <div className="wizard">
      <h1 className={buying ? "light" : undefined}>{buying ? "Buy Currency" : "Sell Your Currency"} In Easy 3 Steps</h1>
      <ol className="steps">{STEPS.map((x, i) => <li key={x} aria-current={i === step ? "step" : undefined}><b>{i + 1}</b> <span>{x}</span></li>)}</ol>
      <p className="strap">Reserve currency online, pay and collect in branch.</p>

      {step === 0 && <>
        <SearchSelect label="Select a collection branch" placeholder="Select a Branch" value={branchId} onChange={(v) => { setBranchId(v); setF({ ...f, time: "" }); }}
          options={branches.map((b) => ({ value: String(b.id), label: b.name }))} />
        {summary(true)}
        <label className="tick"><input type="checkbox" checked={adding} disabled={lines.length === 0} onChange={(e) => setAdding(e.target.checked)} />
          Add Other Currency <small>(Max {maxLines} currencies per order)</small></label>
        <fieldset className="add" disabled={!adding}>
          <SearchSelect label="Select Currency" placeholder="Select Currency" value={code} onChange={setCode}
            options={rates.map((r) => ({ value: r.code, label: r.name, hint: r.code }))} />
          <label>Rate<input value={rate ? Number(rate).toFixed(6) : ""} placeholder="0.00" readOnly tabIndex={-1} /></label>
          <label>FX Amount<input inputMode="decimal" placeholder="0.00" autoComplete="off" disabled={!rate} value={fx}
            onChange={(e) => setEntry({ box: "fx", value: e.target.value.replace(/[,\s]/g, "") })} /></label>
          <label>Total<input inputMode="decimal" placeholder="0.00" autoComplete="off" disabled={!rate} value={gbp} aria-label="Total in pounds"
            onChange={(e) => setEntry({ box: "gbp", value: e.target.value.replace(/[,\s£]/g, "") })} /></label>
          <button type="button" className="plus" onClick={withEntry}>ADD +</button>
        </fieldset>
        {problem && <div className="msg error" role="alert">{problem}</div>}
        <div className="nav"><button type="button" onClick={toDetails}>Next</button></div>
        <ul className="terms">{buying ? <>
          {settings.buyReady > 0 && <li>{days(settings.buyReady)} rate guarantee upon order arrival in branch.</li>}
          <li>Euro and USD normally available within minutes of ordering.</li>
          <li>All currencies should be available within 1 working day.</li>
          <li>For orders over £3,000 please call {SITE.orderPhone} (Monday to Sunday 9am to 5pm).</li>
        </> : <>
          {settings.sell > 0 && <li>{days(settings.sell).toLowerCase()} rate guarantee.</li>}
          <li>For orders of above £3,000 please call {SITE.orderPhone} (Monday to Friday 9am to 5pm).</li>
        </>}</ul>
      </>}

      {step === 1 && <form className="details" onSubmit={(e) => { e.preventDefault(); setStep(2); }}>
        <label>Name<input required minLength={2} maxLength={100} autoComplete="name" value={f.name} onChange={set("name")} /></label>
        <label>Email<input type="email" required autoComplete="email" value={f.email} onChange={set("email")} /></label>
        <label>Mobile<input type="tel" required pattern="[+0-9][0-9 \(\)\-]{6,24}" title="A telephone number" autoComplete="tel" value={f.phone} onChange={set("phone")} /></label>
        {branch?.hours && <div className="pair">
          <label>Collection date (optional)<input type="date" min={now.slice(0, 10)} max={maxDate} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, time: "" })} /></label>
          {slots.length > 0 && <SearchSelect label="Collection time" placeholder="Choose a time" required value={f.time} onChange={(time) => setF({ ...f, time })}
            options={slots.map((t) => ({ value: t, label: t }))} />}
        </div>}
        {f.date && slots.length === 0 && <div className="msg error" role="status">No times are available on that day. Choose another date, or clear it to visit any time during opening hours.</div>}
        {afterLock && <div className="msg error" role="status">Your visit is after the rate guarantee ends, so the total may change. Choose an earlier time to keep this rate.</div>}
        <label>Additional information (optional)<textarea maxLength={1000} value={f.notes} onChange={set("notes")} /></label>
        <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set("website")} style={{ position: "absolute", left: -9999 }} />
        <div className="nav"><button type="button" className="back" onClick={() => setStep(0)}>Back</button><button disabled={!!f.date && slots.length === 0}>Next</button></div>
      </form>}

      {step === 2 && <>
        {summary(false)}
        <dl className="review">
          <div><dt>Branch</dt><dd>{branch?.name}</dd></div>
          <div><dt>Visit</dt><dd>{f.date && f.time ? `${f.date.split("-").reverse().join("/")} at ${f.time}` : "Any time during opening hours"}</dd></div>
          <div><dt>Name</dt><dd>{f.name}</dd></div><div><dt>Email</dt><dd>{f.email}</dd></div><div><dt>Mobile</dt><dd>{f.phone}</dd></div>
          <div><dt>{buying ? "You pay in branch" : "We pay you in branch"}</dt><dd>£{grouped(total)}</dd></div>
        </dl>
        {state.error && <div className="msg error" role="alert">{state.error}</div>}
        <div className="nav"><button type="button" className="back" disabled={sending} onClick={() => setStep(1)}>Back</button>
          <button type="button" disabled={sending} onClick={submit}>{sending ? "Sending..." : "Confirm Order"}</button></div>
      </>}
    </div>
  );
}
