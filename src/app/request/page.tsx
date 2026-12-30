import { rows } from "../../lib/db";
import { submitAction } from "../actions";
import { Messages } from "../ui";
import type { Search } from "../../lib/web";
import { SiteFrame } from "../chrome";

export const metadata = { title: "Request Currency | Access Bureau", description: "Request travel money online and choose a branch and time to visit." };

export default async function RequestPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const branches = await rows("select id,name,opening_hours from branches where active order by code");
  const currencies = await rows("select c.code,c.name from currencies c join exchange_rates r on r.currency=c.code order by 1");
  return (<SiteFrame>
    <main className="narrow"><div className="card">
      {q.done ? (<>
        <h1>Request received</h1>
        <p>Your reference is <strong>{q.done}</strong>. We have emailed you a copy.</p>
        <p>This is a request only. Your transaction is not confirmed or completed until you have heard from the branch and visited.</p>
        <a href="/request">Make another request</a>
      </>) : (<>
        <h1>Request currency</h1><Messages q={q} />
        <form action={submitAction}>
          <label>I want to<select name="type" required defaultValue={q.type ?? "BUY"}><option value="BUY">Buy currency</option><option value="SELL">Sell currency</option></select></label>
          <div className="row">
            <label>Currency<select name="currency" required defaultValue={q.currency}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} - {c.name}</option>)}</select></label>
            <label>Amount of that currency<input name="amount" inputMode="decimal" defaultValue={q.amount} required /></label>
          </div>
          <label>Preferred branch<select name="branchId" defaultValue={q.branch ?? ""}><option value="">No preference</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.opening_hours})</option>)}</select></label>
          <div className="row">
            <label>Visit date<input type="date" name="date" required /></label>
            <label>Visit time<input type="time" name="time" required /></label>
          </div>
          <label>Name<input name="name" required autoComplete="name" /></label>
          <label>Email<input type="email" name="email" required autoComplete="email" /></label>
          <label>Telephone<input type="tel" name="phone" required autoComplete="tel" /></label>
          <label>Additional information<textarea name="notes" maxLength={1000} /></label>
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999 }} />
          <p className="muted">Submitting a request does not confirm or complete a transaction. The rate is confirmed at the branch.</p>
          <button className="big">Send request</button>
        </form>
      </>)}
    </div></main>
  </SiteFrame>);
}
