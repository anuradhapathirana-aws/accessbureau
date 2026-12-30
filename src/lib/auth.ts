import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { one, rows, pool, Db } from "./db";
import { fail } from "./errors";
import { countLogin, loginSucceeded } from "./limits";

export type Permission =
  | "request.view" | "request.manage" | "request.process" | "request.assign_staff" | "request.route"
  | "rate.override" | "transaction.reverse" | "reports.view" | "branches.manage" | "users.manage"
  | "rates.manage" | "emails.manage" | "audit.view";

export interface User {
  id: number; email: string; name: string; role: string;
  branch_id: number | null; permissions: Set<Permission>;
}

export function hashPassword(pw: string): string {
  if (pw.length < 10) fail("Password must be at least 10 characters");
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(pw, salt, 64).toString("hex")}`;
}
function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(scryptSync(pw, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function can(user: User, p: Permission): boolean { return user.permissions.has(p); }
export function require_(user: User, p: Permission): void {
  if (!can(user, p)) fail("You do not have permission to do that");
}
export const isHeadOffice = (u: User) => u.branch_id === null;

export async function logActivity(
  user: User | null, action: string, detail: object = {}, db: Db = pool(), branchId?: number | null,
) {
  await db.query("insert into staff_activity_logs(user_id, branch_id, action, detail) values ($1,$2,$3,$4)",
    [user?.id ?? null, branchId ?? user?.branch_id ?? null, action, JSON.stringify(detail)]);
}

export async function loadUser(id: number): Promise<User | null> {
  const u = await one(
    `select u.id, u.email, u.name, u.role, u.branch_id from branch_users u
     left join branches b on b.id = u.branch_id
     where u.id = $1 and u.active and coalesce(b.active, true)`, [id]);
  if (!u) return null;
  const perms = await rows<{ permission: Permission }>("select permission from role_permissions where role=$1", [u.role]);
  return { ...u, permissions: new Set(perms.map((p) => p.permission)) };
}

// Checked when the account does not exist, so the reply takes as long as for a real one.
const NO_ACCOUNT = `${"0".repeat(32)}:${"0".repeat(128)}`;

export async function login(typed: string, password: string, portal: "head-office" | "branch", ip: string): Promise<string> {
  const email = typed.trim().toLowerCase();
  await countLogin(email, ip); // before the password check, so parallel guesses cannot slip past the limit
  const generic = "Incorrect email or password, or this account cannot sign in here";
  const u = await one("select * from branch_users where email=$1", [email]);
  if (!verifyPassword(password, u?.password_hash ?? NO_ACCOUNT) || !u) {
    await logActivity(null, "login.failed", { userId: u?.id ?? null }, pool(), u?.branch_id);
    fail(generic);
  }
  const user = await loadUser(u.id);
  if (!user || isHeadOffice(user) !== (portal === "head-office")) fail(generic);
  await loginSucceeded(email, ip);
  const token = randomBytes(32).toString("base64url");
  await pool().query("insert into sessions(token_hash,user_id,expires_at) values ($1,$2, now() + interval '10 hours')",
    [sha(token), u.id]);
  await logActivity(user, "login");
  return token;
}

export async function userFromToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const s = await one("select user_id from sessions where token_hash=$1 and expires_at > now()", [sha(token)]);
  return s ? loadUser(s.user_id) : null;
}
export async function logout(token: string) {
  await pool().query("delete from sessions where token_hash=$1", [sha(token)]);
}
