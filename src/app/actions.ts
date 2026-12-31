"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { run, requireUser, clientIp } from "../lib/web";
import * as auth from "../lib/auth";
import * as R from "../lib/requests";
import * as T from "../lib/transactions";
import * as A from "../lib/admin";
import { pool, one } from "../lib/db";
import { retryEmail } from "../lib/email";
import { sendEnquiry } from "../lib/contact";
import { syncRates } from "../lib/rates";
import { AppError, fail } from "../lib/errors";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");
const n = (f: FormData, k: string) => Number(f.get(k)) || null;

/** The order lines posted by the form. Only text fields are taken; submitRequest checks them. */
function orderLines(json: string): R.OrderLine[] {
  let list: unknown;
  try { list = JSON.parse(json); } catch { fail("Your order could not be read. Please try again"); }
  if (!Array.isArray(list)) fail("Your order could not be read. Please try again");
  return (list as any[]).slice(0, R.MAX_LINES + 1).map((l) => ({ currency: String(l?.currency ?? ""), amount: String(l?.amount ?? ""), shownRate: String(l?.shownRate ?? "") }));
}

export async function submitAction(_: { error: string }, f: FormData): Promise<{ error: string }> {
  if (s(f, "website")) redirect("/request"); // bot trap
  let token = "";
  try {
    ({ token } = await R.submitRequest({
      type: s(f, "type"), lines: orderLines(s(f, "lines")), branchId: n(f, "branchId"),
      date: s(f, "date"), time: s(f, "time"), name: s(f, "name"), email: s(f, "email"), phone: s(f, "phone"), notes: s(f, "notes"),
      ip: await clientIp(),
    }));
  } catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    return { error: e instanceof AppError ? e.message : "Something went wrong. Please try again" };
  }
  redirect(`/confirm/${token}?ok=${encodeURIComponent("Order received. We have emailed you a link to this page, where you can follow your order")}`);
}

export async function contactAction(f: FormData) {
  if (s(f, "website")) redirect("/contact"); // bot trap
  await run("/contact#message", async () => sendEnquiry({
    branchId: Number(f.get("branchId")) || 0, name: s(f, "name"), email: s(f, "email"), phone: s(f, "phone"), message: s(f, "message"),
    ip: await clientIp(),
  }), "Thank you. Your message has been sent to the branch");
}

export async function confirmAction(f: FormData) {
  const token = s(f, "token");
  await run(`/confirm/${encodeURIComponent(token)}`, () => R.confirmByToken(token), "Thank you, your visit is confirmed");
}

/** Returns the typed email with the error, so staff do not have to type it again. */
export async function loginAction(_: { error: string; email: string }, f: FormData): Promise<{ error: string; email: string }> {
  const portal = s(f, "portal") === "head-office" ? "head-office" : "branch";
  let token: string;
  try { token = await auth.login(s(f, "email"), s(f, "password"), portal, await clientIp()); }
  catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    return { error: e instanceof AppError ? e.message : "Sign in failed", email: s(f, "email") };
  }
  (await cookies()).set("session", token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 36000,
    secure: (process.env.APP_URL ?? "").startsWith("https:"),
  });
  redirect("/panel");
}
export async function logoutAction() {
  const jar = await cookies();
  const t = jar.get("session")?.value;
  if (t) await auth.logout(t);
  jar.delete("session");
  redirect("/");
}

export async function requestAction(f: FormData) {
  const user = await requireUser();
  const id = Number(f.get("id"));
  const txId = Number(f.get("txId"));
  const reason = s(f, "message");
  const ops: Record<string, () => Promise<unknown>> = {
    accept: () => R.accept(user, id),
    reject: () => R.reject(user, id, reason),
    info: () => R.requestInfo(user, id, reason),
    reschedule: () => R.reschedule(user, id, s(f, "date"), s(f, "time"), reason),
    contact: () => R.contactCustomer(user, id, reason),
    confirm: () => R.confirmByStaff(user, id),
    cancel: () => R.cancel(user, id, reason),
    noshow: () => R.markNoShow(user, id),
    prep: () => R.setPrep(user, id, s(f, "prep")),
    arrive: () => R.markArrived(user, id),
    verify: () => R.verifyCustomer(user, id, s(f, "idType"), s(f, "last4"), f.has("checked")),
    start: () => T.startTransaction(user, id, {
      amount: s(f, "amount"), fee: s(f, "fee"), method: s(f, "method"), notes: s(f, "notes"),
      shownRate: s(f, "shownRate"), overrideRate: s(f, "overrideRate"), customerAgreed: f.has("agreed"),
    }),
    paymentEmail: () => T.sendPaymentInstructions(user, id, reason),
    pay: () => T.recordPayment(user, id, {
      direction: s(f, "direction"), amount: s(f, "amount"), confirmed: f.has("confirmed"),
      method: s(f, "method"), externalRef: s(f, "externalRef"), evidence: s(f, "evidence"),
    }),
    complete: () => T.completeTransaction(user, id, f.has("confirmed")),
    void: () => T.voidTransaction(user, id, reason),
    reverse: () => T.reverseTransaction(user, txId, reason),
    assignBranch: () => R.assignBranch(user, id, Number(f.get("branchId")), reason),
    priority: () => R.setPriority(user, id, s(f, "priority")),
    assignStaff: () => R.assignStaff(user, id, n(f, "staffId")),
  };
  const op = ops[s(f, "op")];
  await run(`/panel/requests/${id}`, op ?? (async () => fail("Unknown action")), "Done");
}

export async function notificationAction(f: FormData) {
  const user = await requireUser();
  const id = n(f, "id");
  await pool().query("update system_notifications set read_at=now() where user_id=$1 and read_at is null and ($2::int is null or id=$2)", [user.id, id]);
  if (f.has("open")) {
    const x = await one("select request_id from system_notifications where id=$1 and user_id=$2", [id, user.id]);
    if (x?.request_id) redirect(`/panel/requests/${x.request_id}`);
  }
  redirect("/panel/notifications");
}

export async function branchAction(f: FormData) {
  const user = await requireUser("branches.manage");
  await run("/panel/branches", () => A.saveBranch(user, n(f, "id"), {
    code: s(f, "code"), name: s(f, "name"), address: s(f, "address"), phone: s(f, "phone"), email: s(f, "email"),
    hours: s(f, "hours"), latitude: s(f, "latitude"), longitude: s(f, "longitude"), active: f.has("active"), managerId: n(f, "managerId"),
  }));
}

export async function userAction(f: FormData) {
  const user = await requireUser("users.manage");
  const id = Number(f.get("id"));
  await run("/panel/staff", async () => {
    if (s(f, "op") === "create") await A.createUser(user, {
      name: s(f, "name"), email: s(f, "email"), password: s(f, "password"), role: s(f, "role"), branchId: n(f, "branchId"),
    });
    else if (s(f, "op") === "reset") await A.resetPassword(user, id, s(f, "password"));
    else await A.setUserActive(user, id, s(f, "op") === "activate");
  });
}

export async function hoPermissionsAction(f: FormData) {
  const user = await requireUser();
  await run("/panel/staff", async () => {
    if (user.role !== "SUPER_ADMIN") fail("Only the Super Admin can change this");
    const chosen = f.getAll("permission").map(String);
    const c = await pool().connect();
    try {
      await c.query("begin");
      await c.query("delete from role_permissions where role='HO_ADMIN'");
      for (const p of new Set(["request.view", ...chosen])) await c.query("insert into role_permissions values ('HO_ADMIN',$1)", [p]);
      await auth.logActivity(user, "role.permissions", { role: "HO_ADMIN", chosen }, c);
      await c.query("commit");
    } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
  });
}

export async function rateAction(f: FormData) {
  const user = await requireUser("rates.manage");
  await run("/panel/rates", async () => {
    if (s(f, "op") === "settings") await A.saveOrderSettings(user, { buyReady: s(f, "buyReady"), buyMax: s(f, "buyMax"), sell: s(f, "sell"), minOrder: s(f, "minOrder") });
    else if (s(f, "op") === "sync") await syncRates().catch((e) => fail(e.message));
    else fail("Unknown action");
  });
}
/** Called by the rates table. Returns a message instead of redirecting, so nothing typed is lost after an error. */
export async function saveRatesAction(list: unknown): Promise<{ error?: string; ok?: string }> {
  const user = await requireUser("rates.manage");
  const text = (v: unknown) => v === undefined ? undefined : String(v);
  const edits = (Array.isArray(list) ? list.slice(0, 300) : []).map((e): A.RateEdit => ({
    currency: String(e?.currency), mid: text(e?.mid), buy: text(e?.buy), sell: text(e?.sell), visible: typeof e?.visible === "boolean" ? e.visible : undefined }));
  try { await A.saveRates(user, edits); }
  catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    return { error: e instanceof AppError ? e.message : "Something went wrong. Nothing was saved" };
  }
  revalidatePath("/panel/rates");
  return { ok: edits.length === 1 ? `${edits[0].currency} saved` : `${edits.length} currencies saved` };
}

export async function emailAction(f: FormData) {
  const user = await requireUser("emails.manage");
  await run("/panel/emails", async () => {
    const op = s(f, "op");
    if (op === "retry") await retryEmail(Number(f.get("id")));
    else if (op === "sender") {
      if (!s(f, "name").trim() || !/^\S+@\S+\.\S+$/.test(s(f, "email"))) fail("Enter a sender name and email");
      for (const [k, v] of [["sender_name", s(f, "name")], ["sender_email", s(f, "email")]])
        await pool().query("update settings set value=$2 where key=$1", [k, v.replace(/[\r\n]/g, " ")]);
    } else {
      if (!s(f, "subject").trim() || !s(f, "body").trim()) fail("Subject and body are required");
      await pool().query("update email_templates set subject=$2, body=$3, enabled=$4 where key=$1",
        [s(f, "key"), s(f, "subject"), s(f, "body").replace(/\r\n/g, "\n"), f.has("enabled")]);
    }
    await auth.logActivity(user, `email.${op}`, { key: s(f, "key") || s(f, "id") });
  });
}
