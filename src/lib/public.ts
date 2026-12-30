import { rows } from "./db";
import { customerRate, STALE } from "./rates";

export interface Rate { code: string; name: string; buy: string; sell: string; updated: Date; sample: boolean } // customer's point of view

/** The one source of rates for every public page. Rates that have stopped updating are left out. */
export async function publicRates(): Promise<Rate[]> {
  const raw = await rows(`select c.code, c.name, r.* from exchange_rates r join currencies c on c.code=r.currency where c.web_visible and not ${STALE} order by c.position nulls last, c.name`);
  return raw.map((x) => ({
    code: x.code, name: x.name, updated: x.updated_at, sample: String(x.source).startsWith("DEMO"),
    buy: customerRate(x.mid_rate, "BUY", x.buy_margin_pct, x.sell_margin_pct),
    sell: customerRate(x.mid_rate, "SELL", x.buy_margin_pct, x.sell_margin_pct),
  }));
}
