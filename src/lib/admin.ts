import { one, rows, tx, pool } from "./db";
import { fail, notFound } from "./errors";
import { parseHours } from "./hours";
import { clearAccountLimits } from "./limits";
import { SETTING_KEYS, type OrderSettings } from "./settings";
import { User, require_, isHeadOffice, hashPassword, logActivity } from "./auth";

export interface BranchInput { code: string; name: string; address: string; phone: string; email: string; hours: string; latitude?: string; longitude?: string; active: boolean; managerId: number | null }

export function saveBranch(user: User, id: number | null, b: BranchInput) {
  return tx(async (c) => {
    require_(user, "branches.manage");
    if (!isHeadOffice(user)) fail("Only Head Office can manage branches");
    if (!b.code.trim() || !b.name.trim() || !b.address.trim() || !b.phone.trim() || !b.email.trim()) fail("Fill in all branch details");
    if (await one("select 1 from branches where code=$1 and id is distinct from $2", [b.code.trim(), id], c)) fail("That branch ID is already used");
    if (b.managerId && !(await one("select 1 from branch_users where id=$1 and branch_id=$2 and role='BRANCH_MANAGER' and active", [b.managerId, id], c)))
      fail("The manager must be an active Branch Manager of this branch");
    if (b.hours.trim() && !parseHours(b.hours)) fail("Write opening hours like: Mon - Fri: 08:00 - 19:00 | Saturday: 09:30 - 17:00 | Sunday: closed");
    const at = [b.latitude, b.longitude].map((x) => x?.trim() || null);
    if ((at[0] === null) !== (at[1] === null)) fail("Fill in both latitude and longitude, or leave both empty");
    if (at.some((x, i) => x !== null && (!/^-?\d{1,3}(\.\d{1,15})?$/.test(x) || Math.abs(Number(x)) > [90, 180][i]))) fail("Write the map position like: 51.523350 and -0.077440");
    const p = [b.code.trim(), b.name.trim(), b.address.trim(), b.phone.trim(), b.email.trim(), b.hours, b.active, b.managerId, ...at];
    const row = id
      ? await one("update branches set code=$1,name=$2,address=$3,phone=$4,email=$5,opening_hours=$6,active=$7,manager_id=$8,latitude=$9,longitude=$10 where id=$11 returning id", [...p, id], c)
      : await one("insert into branches(code,name,address,phone,email,opening_hours,active,manager_id,latitude,longitude) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id", p, c);
    if (!row) notFound();
    await logActivity(user, id ? "branch.update" : "branch.create", { branchId: row.id, ...b }, c, row.id);
    return row.id as number;
  });
}

/** Which roles this user may create or manage. */
export function manageableRoles(user: User): string[] {
  if (user.role === "SUPER_ADMIN") return ["SUPER_ADMIN", "HO_ADMIN", "BRANCH_MANAGER", "BRANCH_SUPERVISOR", "BRANCH_STAFF"];
  if (isHeadOffice(user)) return ["BRANCH_MANAGER", "BRANCH_SUPERVISOR", "BRANCH_STAFF"];
  return ["BRANCH_SUPERVISOR", "BRANCH_STAFF"];
}

export async function listUsers(user: User) {
  require_(user, "users.manage");
  return rows(
    `select u.id,u.name,u.email,u.role,u.active,u.branch_id,b.name branch_name from branch_users u
     left join branches b on b.id=u.branch_id where ($1::int is null or u.branch_id=$1) order by b.name nulls first, u.name`,
    [user.branch_id]);
}

export async function createUser(user: User, n: { name: string; email: string; password: string; role: string; branchId: number | null }) {
  require_(user, "users.manage");
  if (!manageableRoles(user).includes(n.role)) fail("You cannot create that role");
  const ho = n.role === "SUPER_ADMIN" || n.role === "HO_ADMIN";
  const branchId = ho ? null : (user.branch_id ?? n.branchId);
  if (!ho && !branchId) fail("Choose a branch");
  const email = n.email.trim().toLowerCase();
  if (!n.name.trim() || !email.includes("@")) fail("Enter a name and email");
  if (await one("select 1 from branch_users where email=$1", [email])) fail("That email already has an account");
  const row = await one("insert into branch_users(email,name,password_hash,role,branch_id) values ($1,$2,$3,$4,$5) returning id",
    [email, n.name.trim(), hashPassword(n.password), n.role, branchId]);
  await logActivity(user, "user.create", { userId: row.id, role: n.role }, pool(), branchId);
  return row.id as number;
}

async function target(user: User, id: number) {
  require_(user, "users.manage");
  const t = await one("select * from branch_users where id=$1 and ($2::int is null or branch_id=$2)", [id, user.branch_id]);
  if (!t) notFound();
  if (!manageableRoles(user).includes(t.role)) fail("You cannot manage that account");
  return t;
}
export async function resetPassword(user: User, id: number, password: string) {
  const t = await target(user, id);
  const u = await one("update branch_users set password_hash=$2 where id=$1 returning email", [id, hashPassword(password)]);
  await clearAccountLimits(u.email);
  await pool().query("delete from sessions where user_id=$1", [id]);
  await logActivity(user, "user.reset_password", { userId: id }, pool(), t.branch_id);
}
export async function setUserActive(user: User, id: number, active: boolean) {
  const t = await target(user, id);
  if (id === user.id) fail("You cannot deactivate yourself");
  await pool().query("update branch_users set active=$2 where id=$1", [id, active]);
  if (!active) await pool().query("delete from sessions where user_id=$1", [id]);
  await logActivity(user, "user.set_active", { userId: id, active }, pool(), t.branch_id);
}

export async function saveOrderSettings(user: User, v: Record<keyof OrderSettings, string>) {
  require_(user, "rates.manage");
  for (const k of ["buyReady", "buyMax", "sell"] as const)
    if (!/^\d{1,3}$/.test(v[k]) || Number(v[k]) > 168) fail("Enter rate guarantees between 0 and 168 hours");
  if (Number(v.buyMax) < Number(v.buyReady)) fail("The longest Buy guarantee cannot be shorter than the time after an order is ready");
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(v.minOrder)) fail("Enter a valid minimum order");
  await tx(async (c) => {
    for (const [k, key] of Object.entries(SETTING_KEYS))
      await c.query("insert into settings values ($1,$2) on conflict (key) do update set value=$2", [key, v[k as keyof OrderSettings]]);
    await logActivity(user, "order.settings", v, c);
  });
}

/** Only the fields that were changed. Margins are named from the company's side: `sell` applies when a customer buys. */
export interface RateEdit { currency: string; mid?: string; buy?: string; sell?: string; visible?: boolean }

export async function saveRates(user: User, edits: RateEdit[]) {
  require_(user, "rates.manage");
  if (!edits.length) fail("There is nothing to save");
  await tx(async (c) => {
    for (const e of edits) {
      const now = (await one("select c.code, r.mid_rate from currencies c left join exchange_rates r on r.currency=c.code where c.code=$1", [e.currency], c)) ?? fail("Unknown currency");
      if (e.mid !== undefined && !(/^\d{1,9}(\.\d{1,8})?$/.test(e.mid) && Number(e.mid) > 0)) fail(`${now.code}: enter a rate above 0, with up to 8 decimals`);
      for (const m of [e.buy, e.sell]) if (m !== undefined && !(/^\d{1,2}(\.\d{1,3})?$/.test(m) && Number(m) < 50)) fail(`${now.code}: enter margins from 0 to under 50, with up to 3 decimals`);
      if (now.mid_rate) await c.query(
        // The date changes only with the rate. Otherwise saving a margin would put a rate that is too old back on sale.
        `update exchange_rates set buy_margin_pct=coalesce($2,buy_margin_pct), sell_margin_pct=coalesce($3,sell_margin_pct), mid_rate=coalesce($4,mid_rate),
           source=case when $4::numeric is null then source else 'Manual' end, updated_at=case when $4::numeric is null then updated_at else now() end where currency=$1`,
        [e.currency, e.buy ?? null, e.sell ?? null, e.mid ?? null]);
      else if (e.mid !== undefined) await c.query("insert into exchange_rates(currency,mid_rate,buy_margin_pct,sell_margin_pct,source) values ($1,$2,$3,$4,'Manual')",
        [e.currency, e.mid, e.buy ?? "2.5", e.sell ?? "2.5"]);
      else if (e.buy !== undefined || e.sell !== undefined) fail(`${now.code}: enter the mid-market rate first`);
      if (e.visible !== undefined) await c.query("update currencies set web_visible=$2 where code=$1", [e.currency, e.visible]);
      await logActivity(user, "rate.update", e, c);
    }
  });
}
