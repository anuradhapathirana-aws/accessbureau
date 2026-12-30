import Decimal from "decimal.js";
import { one, pool, rows, Db } from "./db";
import { fail } from "./errors";
import { customerRate, type TxType } from "./pricing";

export { customerRate, price, type TxType } from "./pricing";

const PROVIDER = "ExchangeRates.dev";
const API = "https://api.exchangerates.dev/v1/rates";
const MAX_AGE_HOURS = 24;
const MAX_JUMP = 0.2;

/** Automatic rates that have stopped updating. Rates typed in by Head Office stay valid until they change them. */
export const STALE = `(source='${PROVIDER}' and updated_at < now() - interval '${MAX_AGE_HOURS} hours')`;

export async function currentRate(currency: string, type: TxType, db: Db = pool()) {
  const r = await one(`select *, ${STALE} stale from exchange_rates where currency=$1`, [currency], db);
  if (!r) fail(`No exchange rate is set for ${currency}`);
  return { mid: r.mid_rate as string, rate: customerRate(r.mid_rate, type, r.buy_margin_pct, r.sell_margin_pct), stale: r.stale as boolean };
}

/** The rate for serving a request: the guaranteed one while it lasts, otherwise today's. */
export async function rateFor(r: { currency: string; type: TxType; quoted_rate: string; rate_locked: boolean }, db: Db = pool()) {
  const now = await currentRate(r.currency, r.type, db);
  return r.rate_locked ? { ...now, rate: r.quoted_rate, locked: true } : { ...now, locked: false };
}

async function get(fetcher: typeof fetch, key: string, kind: "live" | "latest") {
  const res = await fetcher(`${API}/${kind}/GBP`, { headers: { "X-API-Key": key }, signal: AbortSignal.timeout(15_000) });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || !body.success || body.data?.base !== "GBP") throw new Error(`${PROVIDER} ${kind}: ${body.error?.code ?? `HTTP ${res.status}`}`);
  return body.data as { as_of: string; rates: Record<string, number> };
}

/** Daily rates for every currency, replaced by live ones where the provider has them. */
export async function syncRates(fetcher: typeof fetch = fetch): Promise<void> {
  try {
    const key = process.env.EXCHANGERATES_KEY || fail("EXCHANGERATES_KEY is not set");
    const daily = await get(fetcher, key, "latest");
    const live = await get(fetcher, key, "live").catch((e) => { console.error(e.message); return null; });
    // When the market or the feed is down, "live" can be old. The daily rate is then the better one.
    const fresh = live && Date.now() - Date.parse(live.as_of) < 3600_000 ? live.rates : {};
    const found = { ...daily.rates, ...fresh };
    const known = await rows("select c.code, r.mid_rate, r.source from currencies c left join exchange_rates r on r.currency=c.code order by c.code");
    let n = 0;
    const held: string[] = [];
    for (const { code, mid_rate, source } of known) {
      const v = Number(found[code]);
      if (!(v > 0)) continue;
      // A sudden large move is more likely bad data than a real change, so a person must confirm it by typing the rate in.
      if (mid_rate && source === PROVIDER && new Decimal(v).div(mid_rate).minus(1).abs().gt(MAX_JUMP)) { held.push(code); continue; }
      n++;
      await pool().query(
        `insert into exchange_rates(currency, mid_rate, source) values ($1,$2,$3)
         on conflict (currency) do update set mid_rate=$2, source=$3, updated_at=now()`, [code, v, PROVIDER]);
    }
    if (!n) throw new Error(`${PROVIDER} returned no usable rates`);
    await pool().query("insert into rate_sync_log(ok, detail) values ($1,$2)", [!held.length,
      `${n} currencies updated${held.length ? `. Not updated because the rate moved over 20%: ${held.join(", ")}. Check and enter these by hand` : ""}`]);
  } catch (e) {
    await pool().query("insert into rate_sync_log(ok, detail) values (false,$1)", [(e as Error).message]);
    throw e;
  }
}
