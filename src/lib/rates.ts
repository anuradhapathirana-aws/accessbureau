import Decimal from "decimal.js";
import { one, pool, rows, Db } from "./db";
import { fail } from "./errors";

export type TxType = "BUY" | "SELL"; // from the customer's point of view

/** Customer rate (foreign units per £1). BUY: customer buys currency; SELL: customer sells it. */
export function customerRate(mid: Decimal.Value, type: TxType, buyPct: Decimal.Value, sellPct: Decimal.Value): string {
  const m = new Decimal(mid);
  const factor = type === "BUY" ? new Decimal(1).minus(new Decimal(sellPct).div(100)) : new Decimal(1).plus(new Decimal(buyPct).div(100));
  return m.times(factor).toFixed(8);
}

export async function currentRate(currency: string, type: TxType, db: Db = pool()) {
  const r = await one("select * from exchange_rates where currency=$1", [currency], db);
  if (!r) fail(`No exchange rate is set for ${currency}`);
  return { mid: r.mid_rate as string, rate: customerRate(r.mid_rate, type, r.buy_margin_pct, r.sell_margin_pct) };
}

export function price(type: TxType, foreign: string, rate: string, mid: string, fee: string) {
  const base = new Decimal(foreign).div(rate).toDecimalPlaces(2);
  const atMid = new Decimal(foreign).div(mid).toDecimalPlaces(2);
  const f = new Decimal(fee);
  const gbp = type === "BUY" ? base.plus(f) : base.minus(f);
  if (gbp.lte(0)) fail("The fee cannot be as large as the payout");
  const margin = (type === "BUY" ? base.minus(atMid) : atMid.minus(base)).plus(f);
  return { gbp: gbp.toFixed(2), margin: margin.toFixed(2) };
}

export async function syncRates(fetcher: typeof fetch = fetch): Promise<void> {
  try {
    const key = process.env.APILAYER_KEY || fail("APILAYER_KEY is not set");
    const codes = (await rows("select code from currencies order by code")).map((r) => r.code);
    const res = await fetcher(`https://api.apilayer.com/exchangerates_data/latest?base=GBP&symbols=${codes.join(",")}`,
      { headers: { apikey: key }, signal: AbortSignal.timeout(15_000) });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.success || data.base !== "GBP") fail(`APILayer error (HTTP ${res.status})`);
    let n = 0;
    for (const code of codes) {
      const v = Number(data.rates?.[code]);
      if (!(v > 0)) continue;
      n++;
      await pool().query(
        `insert into exchange_rates(currency, mid_rate, source) values ($1,$2,'APILayer')
         on conflict (currency) do update set mid_rate=$2, source='APILayer', updated_at=now()`, [code, v]);
    }
    await pool().query("insert into rate_sync_log(ok, detail) values (true,$1)", [`${n} currencies updated`]);
  } catch (e) {
    await pool().query("insert into rate_sync_log(ok, detail) values (false,$1)", [(e as Error).message]);
    throw e;
  }
}
