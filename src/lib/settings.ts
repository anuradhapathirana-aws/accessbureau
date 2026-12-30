import { pool, rows, Db } from "./db";

/**
 * Head Office settings for online orders. Hours of 0 mean no rate guarantee.
 * Buy: held while the order is prepared, then `buyReady` hours once ready, but never past `buyMax` hours from ordering.
 */
export interface OrderSettings { buyReady: number; buyMax: number; sell: number; minOrder: number }
export const SETTING_KEYS: Record<keyof OrderSettings, string> = {
  buyReady: "buy_lock_ready_hours", buyMax: "buy_lock_max_hours", sell: "sell_lock_hours", minOrder: "min_order_gbp" };

export async function orderSettings(db: Db = pool()): Promise<OrderSettings> {
  const s = Object.fromEntries((await rows("select key,value from settings where key = any($1)", [Object.values(SETTING_KEYS)], db)).map((r) => [r.key, r.value]));
  return Object.fromEntries(Object.entries(SETTING_KEYS).map(([k, key]) => [k, Number(s[key] ?? 0)])) as unknown as OrderSettings;
}
