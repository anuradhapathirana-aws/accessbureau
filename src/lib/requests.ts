import { randomBytes } from "node:crypto";
import type pg from "pg";
import { one, rows, tx, pool, Db } from "./db";
import { AppError, fail, notFound } from "./errors";
import { User, require_, can, isHeadOffice, logActivity } from "./auth";
import { queueEmail } from "./email";
import { currentRate, TxType } from "./rates";

export const STATUS_LABEL: Record<string, string> = {
  NEW: "New Request", PENDING_REVIEW: "Pending Review", ACCEPTED: "Accepted", REJECTED: "Rejected",
  AWAITING_CONFIRMATION: "Awaiting Confirmation", RESCHEDULED: "Rescheduled", CUSTOMER_CONFIRMED: "Customer Confirmed",
  CUSTOMER_ARRIVED: "Customer Arrived", VERIFICATION: "Verification in Progress", PROCESSING: "Processing",
  AWAITING_PAYMENT: "Awaiting Payment", AWAITING_HANDOVER: "Awaiting Currency Handover", COMPLETED: "Completed",
  CANCELLED: "Cancelled", NO_SHOW: "No Show",
};
export const UNREVIEWED = ["NEW", "PENDING_REVIEW", "AWAITING_CONFIRMATION", "RESCHEDULED"];
export const BOOKED = ["ACCEPTED", "CUSTOMER_CONFIRMED", "RESCHEDULED"];
export const CLOSED = ["REJECTED", "COMPLETED", "CANCELLED", "NO_SHOW"];

const appUrl = () => process.env.APP_URL || "http://localhost:3000";
export const fmtVisit = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} at ${v.slice(11, 16)}`;

/** The single branch-isolation rule: every staff read and write of a request goes through here. */
export async function getRequest(user: User, id: number, db: Db = pool(), lock = false) {
  require_(user, "request.view");
  const r = await one(
    `select r.*, c.name customer_name, c.email customer_email, c.phone customer_phone,
       b.name branch_name, b.address branch_address, b.phone branch_phone, a.visit_at
     from customer_requests r
     join customers c on c.id = r.customer_id
     left join branches b on b.id = r.branch_id
     left join customer_appointments a on a.request_id = r.id and a.current
     where r.id = $1 and ($2::int is null or r.branch_id = $2)
     ${lock ? "for update of r" : ""}`, [id, user.branch_id], db);
  return r ?? notFound();
}

export async function listRequests(user: User, f: { q?: string; status?: string; unassigned?: boolean } = {}) {
  require_(user, "request.view");
  return rows(
    `select r.id, r.reference, r.type, r.currency, r.amount, r.status, r.priority, r.created_at,
       c.name customer_name, b.name branch_name, a.visit_at
     from customer_requests r join customers c on c.id=r.customer_id
     left join branches b on b.id=r.branch_id
     left join customer_appointments a on a.request_id=r.id and a.current
     where ($1::int is null or r.branch_id=$1)
       and ($2::text is null or r.reference ilike '%'||$2||'%' or c.name ilike '%'||$2||'%' or c.phone like '%'||$2||'%')
       and ($3::text is null or r.status=$3)
       and (not $4 or r.branch_id is null)
     order by case r.priority when 'URGENT' then 0 when 'HIGH' then 1 else 2 end, r.created_at desc limit 200`,
    [user.branch_id, f.q?.trim() || null, f.status || null, !!f.unassigned]);
}

export async function notify(db: Db, requestId: number | null, branchId: number | null, title: string) {
  await db.query(
    `insert into system_notifications(user_id, branch_id, request_id, title)
     select id, $1, $2, $3 from branch_users
     where active and (branch_id = $1 or role in ('SUPER_ADMIN','HO_ADMIN'))`, [branchId, requestId, title]);
}

export function mailVars(r: any, extra: Record<string, string> = {}): Record<string, string> {
  return {
    name: r.customer_name, reference: r.reference, type: r.type === "BUY" ? "Buy currency" : "Sell currency",
    currency: r.currency, amount: `${r.amount} ${r.currency}`, branch: r.branch_name ?? "To be assigned",
    address: r.branch_address ?? "", phone: r.branch_phone ?? "our head office",
    visit: r.visit_at ? fmtVisit(r.visit_at) : "", status: STATUS_LABEL[r.status],
    link: `${appUrl()}/confirm/${r.confirm_token}`, message: "", ...extra,
  };
}

/** Changes status and records who, when, where and why. */
export async function setStatus(c: pg.PoolClient, r: any, user: User | null, to: string, comment = "") {
  await c.query("update customer_requests set status=$2, updated_at=now() where id=$1", [r.id, to]);
  await c.query(
    `insert into request_status_history(request_id, previous_status, new_status, staff_id, branch_id, comment)
     values ($1,$2,$3,$4,$5,$6)`, [r.id, r.status, to, user?.id ?? null, r.branch_id, comment]);
  await logActivity(user, "request.status", { requestId: r.id, from: r.status, to }, c, r.branch_id);
  r.status = to;
}

/** Locks the request, checks permission, assignment and current status, then runs fn. */
export function act<T>(
  user: User, id: number, perm: "request.manage" | "request.process", from: string[],
  fn: (c: pg.PoolClient, r: any) => Promise<T>,
): Promise<T> {
  return tx(async (c) => {
    const r = await getRequest(user, id, c, true);
    require_(user, perm);
    if (user.role === "BRANCH_STAFF" && r.assigned_staff_id && r.assigned_staff_id !== user.id)
      fail("This request is assigned to another member of staff");
    if (!r.branch_id) fail("Assign this request to a branch first");
    if (!from.includes(r.status)) fail(`Not possible while the request is "${STATUS_LABEL[r.status]}"`);
    return fn(c, r);
  });
}

function parseVisit(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail("Enter a valid visit date and time");
  const d = new Date(`${date}T${time}:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) fail("Enter a valid visit date and time");
  return `${date} ${time}:00`;
}
async function assertFuture(db: Db, visit: string) {
  const r = await one(
    "select $1::timestamp > localtimestamp as future, $1::timestamp < localtimestamp + interval '90 days' as soon",
    [visit], db);
  if (!r.future || !r.soon) fail("The visit must be in the future and within 90 days");
}
async function setVisit(c: pg.PoolClient, requestId: number, visit: string) {
  await c.query("update customer_appointments set current=false where request_id=$1 and current", [requestId]);
  await c.query("insert into customer_appointments(request_id, visit_at) values ($1,$2)", [requestId, visit]);
}

export interface Submission {
  type: string; currency: string; amount: string; branchId: number | null;
  date: string; time: string; name: string; email: string; phone: string; notes?: string;
}

export async function submitRequest(s: Submission): Promise<{ id: number; reference: string }> {
  const type = (s.type === "BUY" || s.type === "SELL" ? s.type : fail("Choose Buy or Sell")) as TxType;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s.amount) || Number(s.amount) <= 0) fail("Enter a valid amount");
  const name = s.name.trim(), email = s.email.trim().toLowerCase(), phone = s.phone.trim(), notes = (s.notes ?? "").trim();
  if (name.length < 2 || name.length > 100) fail("Enter your name");
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) || email.length > 200) fail("Enter a valid email address");
  if (!/^[+\d][\d ()-]{6,24}$/.test(phone)) fail("Enter a valid telephone number");
  if (notes.length > 1000) fail("Additional information is too long");
  const visit = parseVisit(s.date, s.time);

  return tx(async (c) => {
    await assertFuture(c, visit);
    const recent = await one(
      `select count(*)::int n from customer_requests r join customers c on c.id=r.customer_id
       where c.email=$1 and r.created_at > now() - interval '1 hour'`, [email], c);
    if (recent.n >= 5) fail("Too many requests from this email address. Please call the branch");
    if (s.branchId && !(await one("select 1 from branches where id=$1 and active", [s.branchId], c)))
      fail("That branch is not available");
    const { rate } = await currentRate(s.currency, type, c);
    const cust = await one("insert into customers(name,email,phone) values ($1,$2,$3) returning id", [name, email, phone], c);
    const { reference } = await one(
      "select 'AB-REQ-' || to_char(now(),'YYYY') || '-' || lpad(nextval('request_ref_seq')::text, 5, '0') as reference", [], c);
    const { id } = await one(
      `insert into customer_requests(reference,customer_id,branch_id,type,currency,amount,quoted_rate,notes,status,confirm_token)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'NEW',$9) returning id`,
      [reference, cust.id, s.branchId, type, s.currency, s.amount, rate, notes, randomBytes(24).toString("base64url")], c);
    await setVisit(c, id, visit);
    await c.query(
      "insert into request_status_history(request_id,new_status,branch_id,comment) values ($1,'NEW',$2,'Submitted online')",
      [id, s.branchId]);
    if (s.branchId) await c.query("insert into branch_request_assignments(request_id,to_branch_id,reason) values ($1,$2,'Customer choice')", [id, s.branchId]);
    await notify(c, id, s.branchId, s.branchId ? `New request ${reference} from ${name}` : `New unassigned request ${reference}`);
    const r = await one(
      `select r.*, c.name customer_name, b.name branch_name, a.visit_at from customer_requests r
       join customers c on c.id=r.customer_id left join branches b on b.id=r.branch_id
       join customer_appointments a on a.request_id=r.id and a.current where r.id=$1`, [id], c);
    await queueEmail(c, "request_received", id, email, mailVars(r));
    return { id, reference };
  });
}

export function accept(user: User, id: number) {
  return act(user, id, "request.manage", UNREVIEWED, async (c, r) => {
    if (r.accepted_at) fail("This request has already been accepted");
    await assertFuture(c, r.visit_at).catch(() => { throw new AppError("The visit time has passed. Reschedule first"); });
    await c.query("update customer_requests set accepted_by=$2, accepted_at=now() where id=$1", [id, user.id]);
    await setStatus(c, r, user, "ACCEPTED");
    await queueEmail(c, "request_accepted", id, r.customer_email, mailVars(r));
    await notify(c, id, r.branch_id, `Request ${r.reference} accepted`);
  });
}

export function reject(user: User, id: number, reason: string) {
  return act(user, id, "request.manage", UNREVIEWED, async (c, r) => {
    if (r.accepted_at) fail("This booking is already accepted. Cancel or reschedule it instead");
    if (!reason.trim()) fail("Give a reason");
    await setStatus(c, r, user, "REJECTED", reason);
    await queueEmail(c, "request_rejected", id, r.customer_email, mailVars(r, { message: reason }));
    await notify(c, id, r.branch_id, `Request ${r.reference} rejected`);
  });
}

export function requestInfo(user: User, id: number, message: string) {
  return act(user, id, "request.manage", UNREVIEWED, async (c, r) => {
    if (r.accepted_at) fail("This booking is already accepted. Cancel or reschedule it instead");
    if (!message.trim()) fail("Say what information is needed");
    await setStatus(c, r, user, "AWAITING_CONFIRMATION", message);
    await queueEmail(c, "info_required", id, r.customer_email, mailVars(r, { message }));
  });
}

export function reschedule(user: User, id: number, date: string, time: string, message: string) {
  return act(user, id, "request.manage", [...UNREVIEWED, ...BOOKED, "NO_SHOW"], async (c, r) => {
    const visit = parseVisit(date, time);
    await assertFuture(c, visit);
    await setVisit(c, id, visit);
    r.visit_at = visit;
    await setStatus(c, r, user, "RESCHEDULED", `${fmtVisit(visit)}. ${message}`);
    await queueEmail(c, "rescheduled", id, r.customer_email, mailVars(r, { message }));
  });
}

export function contactCustomer(user: User, id: number, message: string) {
  return act(user, id, "request.manage", Object.keys(STATUS_LABEL), async (c, r) => {
    if (!message.trim()) fail("Write a message");
    await queueEmail(c, "contact_customer", id, r.customer_email, mailVars(r, { message }));
    await logActivity(user, "request.contact", { requestId: id, message }, c, r.branch_id);
  });
}

async function markConfirmed(c: pg.PoolClient, r: any, user: User | null) {
  await c.query("update customer_appointments set confirmed_by_customer_at=now() where request_id=$1 and current", [r.id]);
  await setStatus(c, r, user, "CUSTOMER_CONFIRMED", user ? "Confirmed with staff" : "Confirmed by customer link");
  await queueEmail(c, "visit_confirmed", r.id, r.customer_email, mailVars(r));
  await notify(c, r.id, r.branch_id, `Visit confirmed for ${r.reference}`);
}
export function confirmByStaff(user: User, id: number) {
  return act(user, id, "request.manage", ["ACCEPTED", "RESCHEDULED"], async (c, r) => {
    if (!r.accepted_at) fail("Accept the request first");
    await markConfirmed(c, r, user);
  });
}
export async function findByToken(token: string, db: Db = pool(), lock = false) {
  return one(
    `select r.*, c.name customer_name, c.email customer_email, b.name branch_name, b.address branch_address,
       b.phone branch_phone, a.visit_at
     from customer_requests r join customers c on c.id=r.customer_id left join branches b on b.id=r.branch_id
     left join customer_appointments a on a.request_id=r.id and a.current
     where r.confirm_token=$1 ${lock ? "for update of r" : ""}`, [token], db);
}
export function confirmByToken(token: string) {
  return tx(async (c) => {
    const r = (await findByToken(token, c, true)) ?? notFound();
    if (!r.accepted_at || !["ACCEPTED", "RESCHEDULED"].includes(r.status)) fail("There is nothing to confirm");
    await markConfirmed(c, r, null);
  });
}

export function markArrived(user: User, id: number) {
  return act(user, id, "request.process", BOOKED, async (c, r) => {
    if (!r.accepted_at) fail("Accept the request first");
    await c.query("insert into customer_visit_records(request_id, arrived_by) values ($1,$2)", [id, user.id]);
    await setStatus(c, r, user, "CUSTOMER_ARRIVED");
    await notify(c, id, r.branch_id, `Customer arrived for ${r.reference}`);
  });
}

export function verifyCustomer(user: User, id: number, idType: string, last4: string, checked: boolean) {
  return act(user, id, "request.process", ["CUSTOMER_ARRIVED"], async (c, r) => {
    if (!checked) fail("Confirm that you have checked the identification");
    if (!idType.trim() || !/^[A-Za-z0-9]{4}$/.test(last4)) fail("Record the ID type and its last 4 characters");
    await c.query("update customer_visit_records set id_type=$2, id_last4=$3, verified_at=now(), verified_by=$4 where request_id=$1",
      [id, idType, last4, user.id]);
    await setStatus(c, r, user, "VERIFICATION", `${idType} checked`);
  });
}

export function cancel(user: User, id: number, reason: string) {
  return act(user, id, "request.manage", [...UNREVIEWED, ...BOOKED, "CUSTOMER_ARRIVED", "VERIFICATION"], async (c, r) => {
    if (!reason.trim()) fail("Give a reason");
    await setStatus(c, r, user, "CANCELLED", reason);
    await queueEmail(c, "cancelled", id, r.customer_email, mailVars(r, { message: reason }));
    await notify(c, id, r.branch_id, `Request ${r.reference} cancelled`);
  });
}

export function markNoShow(user: User, id: number) {
  return act(user, id, "request.manage", BOOKED, async (c, r) => {
    if (!r.accepted_at) fail("Only accepted requests can be marked as no-show");
    const due = await one("select $1::timestamp < localtimestamp as past", [r.visit_at], c);
    if (!due.past) fail("The visit time has not passed yet");
    await setStatus(c, r, user, "NO_SHOW");
  });
}

/** Head office: assign an unassigned request, or move one between branches. */
export function assignBranch(user: User, id: number, branchId: number, reason: string) {
  return tx(async (c) => {
    require_(user, "request.route");
    if (!isHeadOffice(user)) fail("Only Head Office can move requests");
    const r = await getRequest(user, id, c, true);
    if (CLOSED.includes(r.status) || ["CUSTOMER_ARRIVED", "VERIFICATION", "PROCESSING", "AWAITING_PAYMENT", "AWAITING_HANDOVER"].includes(r.status))
      fail("This request can no longer be moved");
    if (r.branch_id === branchId) fail("It is already at that branch");
    if (!(await one("select 1 from branches where id=$1 and active", [branchId], c))) fail("That branch is not available");
    await c.query("insert into branch_request_assignments(request_id,from_branch_id,to_branch_id,assigned_by,reason) values ($1,$2,$3,$4,$5)",
      [id, r.branch_id, branchId, user.id, reason]);
    // The new branch must accept it again.
    await c.query("update customer_requests set branch_id=$2, assigned_staff_id=null, accepted_by=null, accepted_at=null where id=$1", [id, branchId]);
    r.branch_id = branchId;
    await setStatus(c, r, user, "PENDING_REVIEW", `Assigned by Head Office. ${reason}`);
    await notify(c, id, branchId, `Request ${r.reference} assigned to your branch`);
    const moved = await getRequest(user, id, c);
    await queueEmail(c, "contact_customer", id, r.customer_email, mailVars(moved, {
      message: `Your request is now with ${moved.branch_name}, ${moved.branch_address}. The branch will confirm your visit.`,
    }));
  });
}

export function setPriority(user: User, id: number, priority: string) {
  return tx(async (c) => {
    require_(user, "request.route");
    const r = await getRequest(user, id, c, true);
    if (!["NORMAL", "HIGH", "URGENT"].includes(priority)) fail("Unknown priority");
    await c.query("update customer_requests set priority=$2 where id=$1", [id, priority]);
    await logActivity(user, "request.priority", { requestId: id, priority }, c, r.branch_id);
  });
}

export function assignStaff(user: User, id: number, staffId: number | null) {
  return tx(async (c) => {
    require_(user, "request.assign_staff");
    const r = await getRequest(user, id, c, true);
    if (staffId && !(await one("select 1 from branch_users where id=$1 and branch_id=$2 and active", [staffId, r.branch_id], c)))
      fail("Choose a member of this branch");
    await c.query("update customer_requests set assigned_staff_id=$2 where id=$1", [id, staffId]);
    await logActivity(user, "request.assign_staff", { requestId: id, staffId }, c, r.branch_id);
  });
}

export const canRoute = (u: User) => isHeadOffice(u) && can(u, "request.route");
