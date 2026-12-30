import { one, rows, tx, pool } from "./db";
import { fail, notFound } from "./errors";
import { User, require_, isHeadOffice, hashPassword, logActivity } from "./auth";

export interface BranchInput { code: string; name: string; address: string; phone: string; email: string; hours: string; active: boolean; managerId: number | null }

export function saveBranch(user: User, id: number | null, b: BranchInput) {
  return tx(async (c) => {
    require_(user, "branches.manage");
    if (!isHeadOffice(user)) fail("Only Head Office can manage branches");
    if (!b.code.trim() || !b.name.trim() || !b.address.trim() || !b.phone.trim() || !b.email.trim()) fail("Fill in all branch details");
    if (await one("select 1 from branches where code=$1 and id is distinct from $2", [b.code.trim(), id], c)) fail("That branch ID is already used");
    if (b.managerId && !(await one("select 1 from branch_users where id=$1 and branch_id=$2 and role='BRANCH_MANAGER' and active", [b.managerId, id], c)))
      fail("The manager must be an active Branch Manager of this branch");
    const p = [b.code.trim(), b.name.trim(), b.address.trim(), b.phone.trim(), b.email.trim(), b.hours, b.active, b.managerId];
    const row = id
      ? await one("update branches set code=$1,name=$2,address=$3,phone=$4,email=$5,opening_hours=$6,active=$7,manager_id=$8 where id=$9 returning id", [...p, id], c)
      : await one("insert into branches(code,name,address,phone,email,opening_hours,active,manager_id) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id", p, c);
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
  await pool().query("update branch_users set password_hash=$2, failed_logins=0, locked_until=null where id=$1", [id, hashPassword(password)]);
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

export async function saveRate(user: User, currency: string, mid: string, buyPct: string, sellPct: string) {
  require_(user, "rates.manage");
  if (!(Number(mid) > 0) || !(Number(buyPct) >= 0 && Number(buyPct) < 50) || !(Number(sellPct) >= 0 && Number(sellPct) < 50))
    fail("Enter a positive rate and margins between 0 and 50");
  await pool().query(
    `insert into exchange_rates(currency,mid_rate,buy_margin_pct,sell_margin_pct,source) values ($1,$2,$3,$4,'Manual')
     on conflict (currency) do update set mid_rate=$2,buy_margin_pct=$3,sell_margin_pct=$4,
       source=case when exchange_rates.mid_rate=$2 then exchange_rates.source else 'Manual' end, updated_at=now()`,
    [currency, mid, buyPct, sellPct]);
  await logActivity(user, "rate.update", { currency, mid, buyPct, sellPct });
}
