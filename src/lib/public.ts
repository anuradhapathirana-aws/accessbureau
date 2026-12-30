import { rows } from "./db";
import { customerRate } from "./rates";

export interface Rate { code: string; name: string; buy: string; sell: string; updated: Date; sample: boolean } // customer's point of view

const ORDER = ["EUR", "USD", "AUD", "BBD", "BRL", "CAD"];
export async function publicRates(): Promise<Rate[]> {
  const raw = await rows("select c.code, c.name, r.* from exchange_rates r join currencies c on c.code=r.currency order by c.name");
  const rank = (c: string) => (ORDER.includes(c) ? ORDER.indexOf(c) : ORDER.length);
  return raw.sort((a, b) => rank(a.code) - rank(b.code)).map((x) => ({
    code: x.code, name: x.name, updated: x.updated_at, sample: String(x.source).startsWith("DEMO"),
    buy: customerRate(x.mid_rate, "BUY", x.buy_margin_pct, x.sell_margin_pct),
    sell: customerRate(x.mid_rate, "SELL", x.buy_margin_pct, x.sell_margin_pct),
  }));
}
