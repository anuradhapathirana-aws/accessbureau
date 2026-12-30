// Loads settings and orders from the old site's MySQL export as TEST data. Personal details never leave this function:
// names, emails and phone numbers are replaced, and free-text remarks are skipped.
//   npx tsx --env-file=.env scripts/import-old-testdata.ts C:\path\to\export.sql
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { pool, one, tx } from "../src/lib/db";

type Row = Record<string, string | null>;

/** Reads the INSERT statements of a phpMyAdmin/mysqldump export. */
function parse(sql: string, wanted: string[]): Record<string, Row[]> {
  const out: Record<string, Row[]> = Object.fromEntries(wanted.map((t) => [t, []]));
  for (const m of sql.matchAll(/INSERT INTO `(\w+)` \(([^)]*)\) VALUES\s*/g)) {
    if (!wanted.includes(m[1])) continue;
    const cols = m[2].split(",").map((c) => c.replace(/[` ]/g, ""));
    let i = m.index! + m[0].length;
    const space = () => { while (/\s/.test(sql[i])) i++; };
    for (;;) {
      if (sql[i++] !== "(") throw new Error(`Unexpected text in ${m[1]}`);
      const row: Row = {};
      for (const col of cols) {
        space();
        if (sql[i] === "'") {
          let v = "";
          for (i++; ; i++) {
            if (sql[i] === "\\") { i++; v += ({ n: "\n", r: "\r", t: "\t", 0: "\0" } as Record<string, string>)[sql[i]] ?? sql[i]; }
            else if (sql[i] === "'" && sql[i + 1] === "'") { v += "'"; i++; }
            else if (sql[i] === "'") { i++; break; }
            else v += sql[i];
          }
          row[col] = v;
        } else {
          const from = i;
          while (sql[i] !== "," && sql[i] !== ")") i++;
          const v = sql.slice(from, i).trim();
          row[col] = v === "NULL" ? null : v;
        }
        space(); i++; // the comma or closing bracket
      }
      out[m[1]].push(row);
      space();
      if (sql[i] !== ",") break;
      i++; space();
    }
  }
  return out;
}

if (process.env.NODE_ENV === "production") throw new Error("Test data is not allowed in production");
const file = process.argv[2];
if (!file) throw new Error("Give the path of the old site's .sql export");
const old = parse(readFileSync(file, "utf8"), ["currencies", "exchange_rates", "orders", "order_details", "branches"]);

const CODE_FIX: Record<string, string> = { VDN: "VND" }; // typing mistake in the old database
const currency = new Map<string | null, Row & { code: string }>(old.currencies.map((c) => [c.id, { ...c, code: CODE_FIX[c.code!] ?? c.code! }]));
const latest = new Map<string, Row>();
for (const r of old.exchange_rates) if (Number(r.id) > Number(latest.get(r.currency_id!)?.id ?? 0)) latest.set(r.currency_id!, r);

const done = await tx(async (c) => {
  let currencies = 0, orders = 0;
  for (const x of currency.values()) {
    if (x.code === "GBP") continue;
    if (x.buying_margin_type !== "percentage" || x.selling_margin_type !== "percentage") throw new Error(`${x.code} has a fixed margin, which is not supported`);
    await c.query(`insert into currencies(code,name,web_visible,position) values ($1,$2,$3,$4)
      on conflict (code) do update set web_visible=excluded.web_visible, position=excluded.position`,
      [x.code, x.name, x.web_visibility === "yes" && x.status === "active", x.ordering]);
    const mid = latest.get(x.id!)?.api_rate;
    if (!(Number(mid) > 0)) continue;
    // The old "buying" margin is what customers pay when they buy, which is the company's selling margin here.
    // Rates already in use are kept: the old ones are from 2023.
    await c.query(`insert into exchange_rates(currency,mid_rate,buy_margin_pct,sell_margin_pct,source) values ($1,$2,$3,$4,'DEMO - old site, 2023')
      on conflict (currency) do update set buy_margin_pct=excluded.buy_margin_pct, sell_margin_pct=excluded.sell_margin_pct`,
      [x.code, mid, x.selling_margin_value, x.buying_margin_value]);
    currencies++;
  }

  const branch = new Map<string, number>();
  for (const b of old.branches) {
    const id = (await one("select id from branches where code=$1", [b.code!.replace(/^AB/, "")], c))?.id;
    if (!id) throw new Error(`Branch ${b.code} does not exist here. Run setup with --demo first`);
    branch.set(b.id!, id);
  }
  // Old orders never held payment records, so finished ones are shown as history only, without a transaction.
  const STATUS: Record<string, string> = { pending: "NEW", approval: "ACCEPTED", reject: "REJECTED", completed: "COMPLETED", expired: "CANCELLED" };
  for (const [n, o] of old.orders.entries()) {
    const lines = old.order_details.filter((d) => d.order_id === o.id && Number(d.exchange_currency_amount) > 0 && Number(d.exchange_rate) > 0);
    const stem = `OLD-${o.id!.padStart(5, "0")}`;
    if (!lines.length || await one("select 1 from customer_requests where reference=$1", [stem], c)) continue;
    const who = await one("insert into customers(name,email,phone) values ($1,$2,$3) returning id",
      [`Test Customer ${n + 1}`, `test.customer${n + 1}@example.com`, `07700 900${String(n % 1000).padStart(3, "0")}`], c);
    let lead = 0;
    for (const [i, d] of lines.entries()) {
      const { id } = await one("select nextval(pg_get_serial_sequence('customer_requests','id'))::int id", [], c);
      lead ||= id;
      const status = STATUS[o.status!] ?? "CANCELLED", b = branch.get(o.branch_id!)!;
      await c.query(
        `insert into customer_requests(id,lead_id,reference,customer_id,branch_id,type,currency,amount,quoted_rate,quoted_gbp,confirm_token,status,accepted_at,created_at,updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)`,
        [id, lead, i ? `${stem}-${i + 1}` : stem, who.id, b, o.order_mode === "buying" ? "BUY" : "SELL", currency.get(d.exchange_currency_id)!.code,
          d.exchange_currency_amount, d.exchange_rate, d.base_currency_amount, randomBytes(24).toString("base64url"), status,
          ["ACCEPTED", "COMPLETED"].includes(status) ? o.updated_at : null, o.created_at]);
      await c.query("insert into request_status_history(request_id,new_status,branch_id,comment,at) values ($1,$2,$3,$4,$5)",
        [id, status, b, `Test data from the old site (was: ${o.status})`, o.created_at]);
    }
    orders++;
  }
  return { currencies, orders };
});
console.log(`Loaded ${done.currencies} currencies with margins and ${done.orders} orders. Customer details are made up.`);
await pool().end();
