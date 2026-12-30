import { requireUser, type Search } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { customerRate } from "../../../lib/rates";
import { orderSettings } from "../../../lib/settings";
import { rateAction } from "../../actions";
import { Messages, when } from "../../ui";

export default async function Rates({ searchParams }: { searchParams: Search }) {
  await requireUser("rates.manage");
  const list = await rows("select c.code, c.web_visible, r.* from currencies c left join exchange_rates r on r.currency=c.code order by 1");
  const order = await orderSettings();
  const log = await rows("select * from rate_sync_log order by id desc limit 10");
  return (<>
    <h1>Exchange rates and margins</h1><Messages q={await searchParams} />
    <p className="muted">Rates are units of foreign currency per £1. Buy/sell margins are from the company&apos;s point of view: we buy from customers, we sell to customers.</p>
    <form className="card row" action={rateAction}><input type="hidden" name="op" value="settings" />
      <label>Buy: hours guaranteed once ready (0 = none)<input name="buyReady" inputMode="numeric" defaultValue={order.buyReady} required /></label>
      <label>Buy: longest hold from ordering (hours)<input name="buyMax" inputMode="numeric" defaultValue={order.buyMax} required /></label>
      <label>Sell: hours guaranteed (0 = none)<input name="sell" inputMode="numeric" defaultValue={order.sell} required /></label>
      <label>Minimum online order (£)<input name="minOrder" inputMode="decimal" defaultValue={order.minOrder} required /></label><button>Save</button></form>
    <p className="muted">An automatic sync replaces rates typed in by hand. Margins are kept.</p>
    {list.map((x) => <form className="card row" action={rateAction} key={x.code}>
      <input type="hidden" name="currency" value={x.code} />
      <label>{x.code} mid-market rate<input name="mid" defaultValue={x.mid_rate ?? ""} required /></label>
      <label>Company buy margin %<input name="buy" defaultValue={x.buy_margin_pct ?? "2.5"} /></label>
      <label>Company sell margin %<input name="sell" defaultValue={x.sell_margin_pct ?? "2.5"} /></label>
      <div className="muted">{x.mid_rate ? <>Customer buys at {customerRate(x.mid_rate, "BUY", x.buy_margin_pct, x.sell_margin_pct)}<br />sells at {customerRate(x.mid_rate, "SELL", x.buy_margin_pct, x.sell_margin_pct)}<br />{x.source}, {when(x.updated_at)}</> : "No rate yet"}</div>
      <label className="check"><input type="checkbox" name="visible" defaultChecked={x.web_visible} />Show on website</label>
      <button>Save</button>
    </form>)}
    <form action={rateAction}><input type="hidden" name="op" value="sync" /><button>Sync from ExchangeRates.dev now</button></form>
    <div className="card"><h2>Sync log</h2><table><tbody>{log.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{l.ok ? "OK" : "FAILED"}</td><td>{l.detail}</td></tr>)}</tbody></table></div>
  </>);
}
