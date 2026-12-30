import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pool, one, tx } from "./db";
import { hashPassword } from "./auth";
import { TEMPLATES } from "./email";

const ROLES: [string, string, boolean, string[]][] = [
  ["SUPER_ADMIN", "Super Admin", true, ["*"]],
  ["HO_ADMIN", "Head Office Administrator", true, ["request.view", "request.route", "reports.view", "audit.view"]],
  ["BRANCH_MANAGER", "Branch Manager", false, ["request.view", "request.manage", "request.process", "request.assign_staff", "rate.override", "transaction.reverse", "reports.view", "users.manage", "audit.view"]],
  ["BRANCH_SUPERVISOR", "Branch Supervisor", false, ["request.view", "request.manage", "request.process", "request.assign_staff", "rate.override", "reports.view"]],
  ["BRANCH_STAFF", "Branch Staff", false, ["request.view", "request.manage", "request.process"]],
];
const PERMISSIONS = ["request.view", "request.manage", "request.process", "request.assign_staff", "request.route", "rate.override",
  "transaction.reverse", "reports.view", "branches.manage", "users.manage", "rates.manage", "emails.manage", "audit.view"];
// code, name, decimals, demo mid rate (0 = no demo rate). Sample values only.
const CURRENCIES: [string, string, number, number][] = [
  ["EUR", "Euro", 2, 1.205128],
  ["USD", "United States Dollar", 2, 1.3],
  ["AUD", "Australian Dollar", 2, 1.999897],
  ["BBD", "Barbados Dollar", 2, 2.38041],
  ["BRL", "Brazil Real", 2, 6.853949],
  ["CAD", "Canadian Dollar", 2, 1.809231],
  ["AED", "UAE Dirham", 2, 4.66],
  ["INR", "Indian Rupee", 2, 106.0],
  ["TRY", "Turkish Lira", 2, 44.0],
  ["CHF", "Swiss Franc", 2, 0],
  ["CNY", "Chinese Yuan", 2, 0],
  ["CZK", "Czech Koruna", 2, 0],
  ["DKK", "Danish Krone", 2, 0],
  ["HKD", "Hong Kong Dollar", 2, 0],
  ["HUF", "Hungarian Forint", 2, 0],
  ["IDR", "Indonesian Rupiah", 2, 0],
  ["ILS", "Israeli Shekel", 2, 0],
  ["ISK", "Icelandic Krona", 0, 0],
  ["JMD", "Jamaican Dollar", 2, 0],
  ["JPY", "Japanese Yen", 0, 0],
  ["JOD", "Jordanian Dinar", 2, 0],
  ["KES", "Kenyan Shilling", 2, 0],
  ["KRW", "South Korean Won", 0, 0],
  ["KWD", "Kuwaiti Dinar", 2, 0],
  ["MAD", "Moroccan Dirham", 2, 0],
  ["MUR", "Mauritian Rupee", 2, 0],
  ["MXN", "Mexican Peso", 2, 0],
  ["MYR", "Malaysian Ringgit", 2, 0],
  ["NOK", "Norwegian Krone", 2, 0],
  ["NZD", "New Zealand Dollar", 2, 0],
  ["PHP", "Philippine Peso", 2, 0],
  ["PLN", "Polish Zloty", 2, 0],
  ["QAR", "Qatari Riyal", 2, 0],
  ["RON", "Romanian Leu", 2, 0],
  ["SAR", "Saudi Riyal", 2, 0],
  ["SEK", "Swedish Krona", 2, 0],
  ["SGD", "Singapore Dollar", 2, 0],
  ["THB", "Thai Baht", 2, 0],
  ["TTD", "Trinidad and Tobago Dollar", 2, 0],
  ["VND", "Vietnamese Dong", 0, 0],
  ["XCD", "East Caribbean Dollar", 2, 0],
  ["ZAR", "South African Rand", 2, 0],
  ["BGN", "Bulgarian Lev", 2, 0],
  ["OMR", "Omani Rial", 2, 0],
  ["BHD", "Bahraini Dinar", 2, 0],
];

/** Runs each file in db/migrations once, in name order, each in its own transaction. */
async function migrate() {
  await pool().query("create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())");
  const dir = join(process.cwd(), "db/migrations");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await tx(async (c) => {
    await c.query("lock table schema_migrations in exclusive mode");
    if (await one("select 1 from schema_migrations where name=$1", [name], c)) return;
    await c.query(readFileSync(join(dir, name), "utf8"));
    await c.query("insert into schema_migrations(name) values ($1)", [name]);
  });
}

export async function setupDatabase(o: { adminEmail?: string; adminPassword?: string; demo?: boolean }) {
  const db = pool();
  await db.query(readFileSync(join(process.cwd(), "db/schema.sql"), "utf8"));
  await db.query("create table if not exists settings (key text primary key, value text not null)");
  await db.query("insert into settings values ('sender_name','Access Bureau'),('sender_email','no-reply@example.com') on conflict do nothing");
  await migrate();
  for (const p of PERMISSIONS) await db.query("insert into branch_permissions values ($1,$1) on conflict do nothing", [p]);
  for (const [key, name, ho, perms] of ROLES) {
    const isNew = await db.query("insert into branch_roles values ($1,$2,$3) on conflict do nothing", [key, name, ho]);
    // Seed defaults only once, so later changes by the Super Admin survive re-running setup.
    if (isNew.rowCount) for (const p of perms[0] === "*" ? PERMISSIONS : perms)
      await db.query("insert into role_permissions values ($1,$2)", [key, p]);
  }
  for (const [code, name, dec] of CURRENCIES)
    await db.query("insert into currencies values ($1,$2,$3) on conflict do nothing", [code, name, dec]);
  for (const [key, t] of Object.entries(TEMPLATES))
    await db.query("insert into email_templates(key,subject,body) values ($1,$2,$3) on conflict do nothing", [key, t.subject, t.body]);

  if (!(await one("select 1 from branch_users where role='SUPER_ADMIN'"))) {
    if (!o.adminEmail || !o.adminPassword || o.adminPassword.startsWith("change-me"))
      throw new Error("Set ADMIN_EMAIL and a real ADMIN_PASSWORD (10+ characters)");
    await db.query("insert into branch_users(email,name,password_hash,role) values ($1,'Super Admin',$2,'SUPER_ADMIN')",
      [o.adminEmail.toLowerCase(), hashPassword(o.adminPassword)]);
  }
  if (o.demo) {
    if (process.env.NODE_ENV === "production") throw new Error("Demo data is not allowed in production");
    for (const [code, , , rate] of CURRENCIES.filter((x) => x[3] > 0))
      await db.query("insert into exchange_rates(currency,mid_rate,source) values ($1,$2,'DEMO - not a real rate') on conflict do nothing", [code, rate]);
    for (const [n, city, key, address, phone, hours, lat, lon] of [
      ["001", "Liverpool Street", "liverpool", "57 Liverpool Street, London, UK, EC2M 7PR", "020 7283 3597", "Mon - Fri: 08:00 - 19:00 | Saturday: 09:30 - 17:00 | Sunday: 10:00 - 16:00", "51.523350", "-0.077440"],
      ["002", "Victoria Street", "victoria", "201 Victoria Street, London, UK, SW1E 5NE", "020 7828 2747", "Mon - Fri: 08:00 - 19:15 | Saturday: 09:00 - 19:00 | Sunday: 09:00 - 17:00", "51.496710", "-0.144850"],
    ]) {
      const b = await one(
        `insert into branches(code,name,address,phone,email,opening_hours,latitude,longitude) values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (code) do update set name=excluded.name,
           latitude=coalesce(branches.latitude, excluded.latitude), longitude=coalesce(branches.longitude, excluded.longitude) returning id`,
        [n, city, address, phone, `${key}@example.com`, hours, lat, lon]);
      for (const [who, role] of [["manager", "BRANCH_MANAGER"], ["staff", "BRANCH_STAFF"]])
        await db.query("insert into branch_users(email,name,password_hash,role,branch_id) values ($1,$2,$3,$4,$5) on conflict do nothing",
          [`${who}.${key}@example.com`, `${city} ${who}`, hashPassword("Demo-password-1"), role, b.id]);
      await db.query("update branches set manager_id=(select id from branch_users where email=$2) where id=$1",
        [b.id, `manager.${key}@example.com`]);
    }
  }
}
