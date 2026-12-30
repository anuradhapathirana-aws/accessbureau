import { requireUser, type Search } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { customerRate } from "../../../lib/rates";
import { rateAction } from "../../actions";
import { Messages, when } from "../../ui";

export default async function Rates({ searchParams }: { searchParams: Search }) {
  await requireUser("rates.manage");
  const list = await rows("select c.code, r.* from currencies c left join exchange_rates r on r.currency=c.code order by 1");
  const log = await rows("select * from rate_sync_log order by id desc limit 10");
  return (<>
    <h1>Exchange rates and margins</h1><Messages q={await searchParams} />
    <p className="muted">Rates are units of foreign currency per £1. Buy/sell margins are from the company&apos;s point of view: we buy from customers, we sell to customers.</p>
    {list.map((x) => <form className="card row" action={rateAction} key={x.code}>
      <input type="hidden" name="currency" value={x.code} />
      <label>{x.code} mid-market rate<input name="mid" defaultValue={x.mid_rate ?? ""} required /></label>
      <label>Company buy margin %<input name="buy" defaultValue={x.buy_margin_pct ?? "2.5"} /></label>
      <label>Company sell margin %<input name="sell" defaultValue={x.sell_margin_pct ?? "2.5"} /></label>
      <div className="muted">{x.mid_rate ? <>Customer buys at {customerRate(x.mid_rate, "BUY", x.buy_margin_pct, x.sell_margin_pct)}<br />sells at {customerRate(x.mid_rate, "SELL", x.buy_margin_pct, x.sell_margin_pct)}<br />{x.source}, {when(x.updated_at)}</> : "No rate yet"}</div>
      <button>Save</button>
    </form>)}
    <form action={rateAction}><input type="hidden" name="op" value="sync" /><button>Sync from APILayer now</button></form>
    <div className="card"><h2>Sync log</h2><table><tbody>{log.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{l.ok ? "OK" : "FAILED"}</td><td>{l.detail}</td></tr>)}</tbody></table></div>
  </>);
}
