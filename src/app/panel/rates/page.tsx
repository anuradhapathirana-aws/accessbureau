import { requireUser, type Search } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { STALE } from "../../../lib/rates";
import { orderSettings } from "../../../lib/settings";
import { rateAction } from "../../actions";
import { Messages, when } from "../../ui";
import { RateSheet, type RateRow } from "./sheet";

const trim = (n: string | null) => n === null ? "" : n.includes(".") ? n.replace(/\.?0+$/, "") : n;

export default async function Rates({ searchParams }: { searchParams: Search }) {
  await requireUser("rates.manage");
  const [list, order, log] = await Promise.all([
    rows(`select c.code, c.name, c.web_visible, r.mid_rate, r.buy_margin_pct, r.sell_margin_pct, r.source, r.updated_at, coalesce(${STALE}, false) stale
      from currencies c left join exchange_rates r on r.currency=c.code order by c.position nulls last, c.name`),
    orderSettings(), rows("select * from rate_sync_log order by id desc limit 10")]);
  const sheet: RateRow[] = list.map((x) => ({ code: x.code, name: x.name, visible: x.web_visible, stale: x.stale, source: x.source ?? "", updated: when(x.updated_at),
    mid: trim(x.mid_rate), buy: trim(x.buy_margin_pct) || "2.5", sell: trim(x.sell_margin_pct) || "2.5" }));
  const connected = !!process.env.EXCHANGERATES_KEY, last = log[0];
  return (<>
    <div className="head"><h1>Exchange rates</h1><p>All rates are units of foreign currency for £1</p></div>
    <Messages q={await searchParams} />
    <div className="rtop">
      <section className="card sync"><h2>Automatic rates</h2>
        <p className={`state ${!connected ? "off" : !last ? "wait" : last.ok ? "good" : "bad"}`}>{!connected ? "Not connected" : !last ? "Waiting for the first update" : last.ok ? "Working" : "Needs a check"}</p>
        <p className="muted">{!connected ? "The ExchangeRates.dev key is not set up yet, so rates only change when you type them in." : last ? `${when(last.at)}: ${last.detail}` : "The worker updates rates every few minutes."}</p>
        {connected && <form action={rateAction}><input type="hidden" name="op" value="sync" /><button>Update now</button></form>}
        {log.length > 0 && <details><summary>Update history</summary><ul className="log">{log.map((l) => <li key={l.id}><b className={l.ok ? "good" : "bad"}>{l.ok ? "OK" : "Check"}</b> {when(l.at)}<br />{l.detail}</li>)}</ul></details>}
      </section>
      <section className="card"><h2>Online order rules</h2>
        <form className="rules" action={rateAction}><input type="hidden" name="op" value="settings" />
          <fieldset><legend>Rate guarantee when customers buy</legend>
            <label>Hours after the order is ready<input name="buyReady" inputMode="numeric" defaultValue={order.buyReady} required /></label>
            <label>Longest total, in hours from ordering<input name="buyMax" inputMode="numeric" defaultValue={order.buyMax} required /></label></fieldset>
          <fieldset><legend>Rate guarantee when customers sell</legend>
            <label>Hours from ordering<input name="sell" inputMode="numeric" defaultValue={order.sell} required /></label></fieldset>
          <fieldset><legend>Smallest order</legend>
            <label>Total in £<input name="minOrder" inputMode="decimal" defaultValue={order.minOrder} required /></label></fieldset>
          <p className="muted">0 hours means no guarantee.</p><button>Save rules</button></form>
      </section>
    </div>
    <RateSheet list={sheet} />
  </>);
}
