import Decimal from "decimal.js";
import { fail } from "./errors";

// Pure calculations with no database access, so the browser and the server always agree to the penny.
export type TxType = "BUY" | "SELL"; // from the customer's point of view

/** Customer rate (foreign units per £1). BUY: customer buys currency; SELL: customer sells it. */
export function customerRate(mid: Decimal.Value, type: TxType, buyPct: Decimal.Value, sellPct: Decimal.Value): string {
  const m = new Decimal(mid);
  const factor = type === "BUY" ? new Decimal(1).minus(new Decimal(sellPct).div(100)) : new Decimal(1).plus(new Decimal(buyPct).div(100));
  return m.times(factor).toFixed(8);
}

export function price(type: TxType, foreign: string, rate: string, mid: string, fee: string) {
  const base = toGbp(foreign, rate);
  const atMid = toGbp(foreign, mid);
  const f = new Decimal(fee);
  const gbp = type === "BUY" ? base.plus(f) : base.minus(f);
  if (gbp.lte(0)) fail("The fee cannot be as large as the payout");
  const margin = (type === "BUY" ? base.minus(atMid) : atMid.minus(base)).plus(f);
  return { gbp: gbp.toFixed(2), margin: margin.toFixed(2) };
}

const toGbp = (foreign: Decimal.Value, rate: Decimal.Value) => new Decimal(foreign).div(rate).toDecimalPlaces(2);
const typed = (s: string) => (/^\d{1,7}(\.\d{0,2})?$/.test(s) && Number(s) > 0 ? s.replace(/\.$/, "") : null);

/** Two-way calculator: convert what was typed in one box into the other. Empty if it is not a valid amount. */
export const gbpFor = (foreign: string, rate: string) => { const a = typed(foreign); return a ? toGbp(a, rate).toFixed(2) : ""; };
export const foreignFor = (gbp: string, rate: string) => { const a = typed(gbp); return a ? new Decimal(a).times(rate).toFixed(2) : ""; };
/** "1234.5" as "1,234.50". */
export const grouped = (n: Decimal.Value) => new Decimal(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** A length of time in words: "1 day", "36 hours". */
export const hoursText = (h: number) => h % 24 ? `${h} hours` : h === 24 ? "1 day" : `${h / 24} days`;
