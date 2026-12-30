import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { one, pool, tx, Db } from "./db";
import { fail } from "./errors";

/** [how many, in how many minutes]. A branch's staff, or many phones on one mobile network, can share one IP address. */
export const LIMITS = {
  loginPair: [5, 15],     // wrong passwords for one account from one address
  loginIp: [20, 15],      // wrong passwords for any account from one address
  loginAccount: [30, 15], // wrong passwords for one account from everywhere: slows guessing spread over many addresses
  orderIp: [10, 60],
  contactIp: [5, 60],
} as const;
type Limit = keyof typeof LIMITS;

/** Counts one use. False when the limit is already reached. Atomic, so parallel requests cannot slip past it. */
export async function hit(limit: Limit, who: string, db: Db = pool()): Promise<boolean> {
  const [max, minutes] = LIMITS[limit];
  return !!(await one(
    `insert into rate_limits as l (key,hits,resets_at) values ($1, 1, now() + make_interval(mins => $3))
     on conflict (key) do update set
       hits = case when l.resets_at <= now() then 1 else l.hits + 1 end,
       resets_at = case when l.resets_at <= now() then excluded.resets_at else l.resets_at end
     where l.resets_at <= now() or l.hits < $2
     returning 1`, [`${limit}:${who}`, max, minutes], db));
}

const account = (email: string) => createHash("sha256").update(email).digest("hex");

/** Counts a sign-in attempt before the password is checked. The answer is the same whether or not the account exists. */
export function countLogin(email: string, ip: string) {
  const a = account(email);
  // One transaction: an attempt refused by one limit does not use up the others.
  return tx(async (c) => {
    if (!(await hit("loginIp", ip, c)) || !(await hit("loginPair", `${a}:${ip}`, c)) || !(await hit("loginAccount", a, c)))
      fail("Too many attempts. Try again in 15 minutes");
  });
}
/** Only wrong passwords should count, so a successful sign-in takes its own attempt back. */
export async function loginSucceeded(email: string, ip: string) {
  const a = account(email);
  await pool().query("delete from rate_limits where key=$1", [`loginPair:${a}:${ip}`]);
  await pool().query("update rate_limits set hits = greatest(hits - 1, 0) where key = any($1)", [[`loginIp:${ip}`, `loginAccount:${a}`]]);
}
/** After Head Office resets a password. */
export async function clearAccountLimits(email: string) {
  const a = account(email);
  await pool().query("delete from rate_limits where key = $1 or starts_with(key, $2)", [`loginAccount:${a}`, `loginPair:${a}:`]);
}
export async function deleteExpiredLimits() {
  await pool().query("delete from rate_limits where resets_at <= now()");
}

/**
 * The visitor's address from X-Forwarded-For. A visitor can send this header too, but each proxy adds the address it saw to
 * the END, so only the last `hops` entries can be trusted (TRUSTED_PROXY_HOPS: how many proxies are in front of the app).
 * An IPv6 customer controls a whole /64 network, so that counts as one address.
 */
export function visitorIp(forwarded: string | null, hops = Number(process.env.TRUSTED_PROXY_HOPS) || 1): string {
  const list = (forwarded ?? "").split(",").map((x) => x.trim());
  const ip = (list.at(-hops) ?? list[0]).replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6) return "unknown"; // everyone without a readable address shares one limit
  const [head, tail] = ip.toLowerCase().split("%")[0].split("::");
  const start = head ? head.split(":") : [], end = tail ? tail.split(":") : [];
  const full = tail === undefined ? start : [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end];
  return full.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":") + "::/64";
}
