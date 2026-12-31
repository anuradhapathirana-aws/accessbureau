import { randomBytes } from "node:crypto";
import Decimal from "decimal.js";
import type pg from "pg";
import { one, rows, tx, pool, Db } from "./db";
import { AppError, fail, notFound } from "./errors";
import { User, require_, can, isHeadOffice, logActivity } from "./auth";
import { queueEmail } from "./email";
import { currentRate, price, TxType } from "./rates";
import { orderSettings } from "./settings";
import { parseHours, slotsFor } from "./hours";
import { hoursText } from "./pricing";
import { hit } from "./limits";

export const STATUS_LABEL: Record<string, string> = {
  NEW: "New Order", PENDING_REVIEW: "Pending Review", ACCEPTED: "Accepted", REJECTED: "Rejected",
  AWAITING_CONFIRMATION: "Awaiting Confirmation", RESCHEDULED: "Rescheduled", CUSTOMER_CONFIRMED: "Customer Confirmed",
  CUSTOMER_ARRIVED: "Customer Arrived", VERIFICATION: "Verification in Progress", PROCESSING: "Processing",
  AWAITING_PAYMENT: "Awaiting Payment", AWAITING_HANDOVER: "Awaiting Currency Handover", COMPLETED: "Completed",
  CANCELLED: "Cancelled", NO_SHOW: "No Show",
};
export const UNREVIEWED = ["NEW", "PENDING_REVIEW", "AWAITING_CONFIRMATION", "RESCHEDULED"];
export const BOOKED = ["ACCEPTED", "CUSTOMER_CONFIRMED", "RESCHEDULED"];
export const SERVING = ["CUSTOMER_ARRIVED", "VERIFICATION", "PROCESSING", "AWAITING_PAYMENT", "AWAITING_HANDOVER"];
export const CLOSED = ["REJECTED", "COMPLETED", "CANCELLED", "NO_SHOW"];

const appUrl = () => process.env.APP_URL || "http://localhost:3000";
export const fmtVisit = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} at ${v.slice(11, 16)}`;

const TRACK = `select r.*, coalesce(r.rate_expires_at > now(), false) rate_locked,
       c.name customer_name, c.email customer_email, b.name branch_name, b.address branch_address,
       b.phone branch_phone, a.visit_at
     from customer_requests r join customers c on c.id=r.customer_id left join branches b on b.id=r.branch_id
     left join customer_appointments a on a.request_id=r.id and a.current`;

/** The single branch-isolation rule: every staff read and write of a request goes through here. */
export async function getRequest(user: User, id: number, db: Db = pool(), lock = false) {
  require_(user, "request.view");
  const r = await one(
    `select r.*, coalesce(r.rate_expires_at > now(), false) rate_locked,
       c.name customer_name, c.email customer_email, c.phone customer_phone,
       b.name branch_name, b.address branch_address, b.phone branch_phone, a.visit_at
     from customer_requests r
     join customers c on c.id = r.customer_id
     left join branches b on b.id = r.branch_id
     left join customer_appointments a on a.request_id = r.id and a.current
     where r.id = $1 and ($2::int is null or r.branch_id = $2)
     ${lock ? "for update of r" : ""}`, [id, user.branch_id], db);
  return r ?? notFound();
}

/** The tabs on the Orders page. Fixed SQL, never built from input. The first is the default. */
const VIEWS = {
  open: "r.status not in ('REJECTED','COMPLETED','CANCELLED','NO_SHOW')",
  review: "r.accepted_at is null and r.status in ('NEW','PENDING_REVIEW','AWAITING_CONFIRMATION','RESCHEDULED')",
  booked: "r.accepted_at is not null and r.status in ('ACCEPTED','CUSTOMER_CONFIRMED','RESCHEDULED')",
  serving: "r.status in ('CUSTOMER_ARRIVED','VERIFICATION','PROCESSING','AWAITING_PAYMENT','AWAITING_HANDOVER')",
  closed: "r.status in ('REJECTED','COMPLETED','CANCELLED','NO_SHOW')",
  all: "true",
};
export type OrderView = keyof typeof VIEWS;
export const isView = (v?: string): v is OrderView => !!v && Object.hasOwn(VIEWS, v);
export const LIST_LIMIT = 200;

export async function listRequests(user: User, f: { q?: string; status?: string; unassigned?: boolean; view?: OrderView } = {}) {
  require_(user, "request.view");
  return rows(
    `select r.id, r.reference, r.type, r.currency, r.amount, r.quoted_gbp, r.status, r.prep, r.priority, r.created_at,
       c.name customer_name, c.phone customer_phone, b.name branch_name, a.visit_at,
       (select count(*)::int from customer_requests x where x.lead_id=r.lead_id and ($1::int is null or x.branch_id=$1)) lines
     from customer_requests r join customers c on c.id=r.customer_id
     left join branches b on b.id=r.branch_id
     left join customer_appointments a on a.request_id=r.id and a.current
     where ($1::int is null or r.branch_id=$1)
       and ($2::text is null or r.reference ilike '%'||$2||'%' or c.name ilike '%'||$2||'%' or c.phone like '%'||$2||'%')
       and ($3::text is null or r.status=$3)
       and (not $4 or r.branch_id is null)
       and ${VIEWS[f.view ?? "all"]}
     order by case r.priority when 'URGENT' then 0 when 'HIGH' then 1 else 2 end, r.created_at desc limit ${LIST_LIMIT}`,
    [user.branch_id, f.q?.trim() || null, f.status || null, !!f.unassigned]);
}
export async function countRequests(user: User): Promise<Record<OrderView, number>> {
  require_(user, "request.view");
  return (await one(`select ${Object.entries(VIEWS).map(([k, sql]) => `count(*) filter (where ${sql})::int "${k}"`).join(", ")}
    from customer_requests r where ($1::int is null or r.branch_id=$1)`, [user.branch_id]))!;
}

export async function notify(db: Db, requestId: number | null, branchId: number | null, title: string) {
  await db.query(
    `insert into system_notifications(user_id, branch_id, request_id, title)
     select id, $1, $2, $3 from branch_users
     where active and (branch_id = $1 or role in ('SUPER_ADMIN','HO_ADMIN'))`, [branchId, requestId, title]);
}

const ukTime = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });
/** What the customer has been promised about the rate. Shown on the tracking page and in emails. */
export function rateNote(r: any): string {
  if (!r.rate_expires_at) return "The exchange rate is confirmed at the branch.";
  const until = ukTime(r.rate_expires_at);
  if (r.rate_expires_at <= new Date()) return `Your rate guarantee ended on ${until}. The rate on the day of your visit applies.`;
  const terms = "It covers the amount ordered, if you complete your order at the branch by then. After that, the rate on the day applies.";
  return r.type === "BUY" && r.prep !== "READY"
    ? `Your rate is held while we prepare your order, then for ${hoursText(r.rate_ready_hours)} once it is ready to collect, and no later than ${until}. ${terms}`
    : `Your rate is guaranteed until ${until}. ${terms}`;
}

/** Progress shown to the customer. `at` is the last step reached. */
export function trackSteps(r: any): { steps: string[]; at: number } {
  const steps = r.type === "BUY" ? ["Received", "Confirmed", "Being prepared", "Ready to collect", "Completed"] : ["Received", "Confirmed", "Completed"];
  if (r.status === "COMPLETED") return { steps, at: steps.length - 1 };
  const serving = SERVING.includes(r.status);
  if (r.type === "BUY" && (serving || r.prep === "READY")) return { steps, at: 3 };
  if (r.type === "BUY" && r.prep === "PREPARING") return { steps, at: 2 };
  return { steps, at: r.accepted_at ? 1 : 0 };
}

export function mailVars(r: any, extra: Record<string, string> = {}): Record<string, string> {
  return {
    name: r.customer_name, reference: r.reference, type: r.type === "BUY" ? "Buy currency" : "Sell currency",
    currency: r.currency, amount: `${r.amount} ${r.currency}`, branch: r.branch_name ?? "To be assigned",
    address: r.branch_address ?? "", phone: r.branch_phone ?? "our head office",
    visit: r.visit_at ? fmtVisit(r.visit_at) : "No time chosen. Please visit during opening hours", status: STATUS_LABEL[r.status],
    link: `${appUrl()}/confirm/${r.confirm_token}`, message: "",
    rate: `${Number(r.quoted_rate)} ${r.currency} per £1`, total: r.quoted_gbp ? `£${r.quoted_gbp}` : "confirmed at the branch", rate_note: rateNote(r), ...extra,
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
      fail("This order is assigned to another member of staff");
    if (!r.branch_id) fail("Assign this order to a branch first");
    if (!from.includes(r.status)) fail(`Not possible while the order is "${STATUS_LABEL[r.status]}"`);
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

export interface OrderLine {
  currency: string; amount: string;
  shownRate?: string;           // the rate on the customer's screen; the server never uses it as the price
}
export interface Submission {
  type: string; lines: OrderLine[]; branchId: number | null;
  date?: string; time?: string; // optional, but both or neither
  name: string; email: string; phone: string; notes?: string;
  ip: string; // from clientIp(), to limit orders per visitor
}
export const MAX_LINES = 4;

/** Saves an online order. Each currency becomes its own request, joined by lead_id, with one reference stem and one email. */
export async function submitRequest(s: Submission): Promise<{ id: number; reference: string; token: string }> {
  const type = (s.type === "BUY" || s.type === "SELL" ? s.type : fail("Choose Buy or Sell")) as TxType;
  if (!s.lines.length) fail("Add a currency to your order");
  if (s.lines.length > MAX_LINES) fail(`You can order up to ${MAX_LINES} currencies at a time`);
  if (new Set(s.lines.map((l) => l.currency)).size !== s.lines.length) fail("Each currency can only be added once");
  for (const l of s.lines) if (!/^\d{1,7}(\.\d{1,2})?$/.test(l.amount) || Number(l.amount) <= 0) fail("Enter a valid amount");
  const name = s.name.trim(), email = s.email.trim().toLowerCase(), phone = s.phone.trim(), notes = (s.notes ?? "").trim();
  if (name.length < 2 || name.length > 100) fail("Enter your name");
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) || email.length > 200) fail("Enter a valid email address");
  if (!/^[+\d][\d ()-]{6,24}$/.test(phone)) fail("Enter a valid telephone number");
  if (notes.length > 1000) fail("Additional information is too long");
  const visit = s.date || s.time ? parseVisit(s.date ?? "", s.time ?? "") : null;

  return tx(async (c) => {
    // Inside the transaction, so only orders that are really placed count.
    if (!(await hit("orderIp", s.ip, c))) fail("Too many orders from your internet connection just now. Please call the branch");
    if (visit) await assertFuture(c, visit);
    const recent = await one(
      `select count(distinct r.lead_id)::int n from customer_requests r join customers c on c.id=r.customer_id
       where c.email=$1 and r.created_at > now() - interval '1 hour'`, [email], c);
    if (recent.n >= 5) fail("Too many orders from this email address. Please call the branch");
    const branch = s.branchId ? (await one("select opening_hours from branches where id=$1 and active", [s.branchId], c)) ?? fail("That branch is not available") : null;
    const hours = branch && parseHours(branch.opening_hours);
    if (visit && hours && !slotsFor(hours, visit.slice(0, 10)).includes(visit.slice(11, 16)))
      fail("The branch is not open for collection at that time. Choose another time");

    const lines: (OrderLine & { rate: string; gbp: string })[] = [];
    for (const l of s.lines) {
      if (!(await one("select 1 from currencies where code=$1 and web_visible", [l.currency], c))) fail(`${l.currency} is not available online. Please call the branch`);
      const { rate, mid, stale } = await currentRate(l.currency, type, c);
      if (stale) fail(`Online ordering for ${l.currency} is paused while we update the rate. Please call the branch`);
      if (l.shownRate && Number(l.shownRate) !== Number(rate)) fail(`The ${l.currency} rate has just changed. Check the new total and send your order again`);
      lines.push({ ...l, rate, gbp: price(type, l.amount, rate, mid, "0").gbp });
    }
    const total = lines.reduce((sum, l) => sum.plus(l.gbp), new Decimal(0));
    const set = await orderSettings(c);
    if (total.lt(set.minOrder)) fail(`The minimum online order is £${set.minOrder}`);
    const lock = type === "BUY" ? (set.buyReady > 0 ? set.buyMax : 0) : set.sell;

    const cust = await one("insert into customers(name,email,phone) values ($1,$2,$3) returning id", [name, email, phone], c);
    const { reference: stem } = await one(
      "select 'AB-REQ-' || to_char(now(),'YYYY') || '-' || lpad(nextval('request_ref_seq')::text, 5, '0') as reference", [], c);
    let lead = 0;
    for (const [i, l] of lines.entries()) {
      const { id } = await one("select nextval(pg_get_serial_sequence('customer_requests','id'))::int id", [], c);
      lead ||= id;
      await c.query(
        `insert into customer_requests(id,lead_id,reference,customer_id,branch_id,type,currency,amount,quoted_rate,notes,confirm_token,quoted_gbp,rate_ready_hours,rate_expires_at,status)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, case when $14::numeric > 0 then now() + $14::numeric * interval '1 hour' end, 'NEW')`,
        [id, lead, i ? `${stem}-${i + 1}` : stem, cust.id, s.branchId, type, l.currency, l.amount, l.rate, notes,
          randomBytes(24).toString("base64url"), l.gbp, type === "BUY" ? set.buyReady : null, lock]);
      if (visit) await setVisit(c, id, visit);
      await c.query(
        "insert into request_status_history(request_id,new_status,branch_id,comment) values ($1,'NEW',$2,'Submitted online')", [id, s.branchId]);
      if (s.branchId) await c.query("insert into branch_request_assignments(request_id,to_branch_id,reason) values ($1,$2,'Customer choice')", [id, s.branchId]);
    }
    await notify(c, lead, s.branchId, `${s.branchId ? `New order ${stem} from ${name}` : `New unassigned order ${stem}`}${lines.length > 1 ? ` (${lines.length} currencies)` : ""}`);
    const r = (await rows(`${TRACK} where r.id=$1`, [lead], c))[0];
    await queueEmail(c, "request_received", lead, email, mailVars(r, {
      currency: lines.map((l) => l.currency).join(", "),
      amount: lines.map((l) => `${new Decimal(l.amount).toFixed(2)} ${l.currency}`).join(" + "),
      rate: lines.map((l) => `${Number(l.rate)} ${l.currency} per £1`).join(", "), total: `£${total.toFixed(2)}`,
    }));
    return { id: lead, reference: stem, token: r.confirm_token };
  });
}

export function accept(user: User, id: number) {
  return act(user, id, "request.manage", UNREVIEWED, async (c, r) => {
    if (r.accepted_at) fail("This order has already been accepted");
    if (r.visit_at) await assertFuture(c, r.visit_at).catch(() => { throw new AppError("The visit time has passed. Reschedule first"); });
    await c.query("update customer_requests set accepted_by=$2, accepted_at=now() where id=$1", [id, user.id]);
    await setStatus(c, r, user, "ACCEPTED");
    await queueEmail(c, "request_accepted", id, r.customer_email, mailVars(r));
    await notify(c, id, r.branch_id, `Order ${r.reference} accepted`);
  });
}

export function reject(user: User, id: number, reason: string) {
  return act(user, id, "request.manage", UNREVIEWED, async (c, r) => {
    if (r.accepted_at) fail("This booking is already accepted. Cancel or reschedule it instead");
    if (!reason.trim()) fail("Give a reason");
    await setStatus(c, r, user, "REJECTED", reason);
    await queueEmail(c, "request_rejected", id, r.customer_email, mailVars(r, { message: reason }));
    await notify(c, id, r.branch_id, `Order ${r.reference} rejected`);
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
    if (!r.accepted_at) fail("Accept the order first");
    await markConfirmed(c, r, user);
  });
}
/** Every currency in the order that a private customer link belongs to, first line first. Empty if the link is wrong. */
export function findOrder(token: string, db: Db = pool(), lock = false): Promise<any[]> {
  return rows(`${TRACK} where r.lead_id = (select lead_id from customer_requests where confirm_token=$1)
     order by r.id ${lock ? "for update of r" : ""}`, [token], db);
}
export function confirmByToken(token: string) {
  return tx(async (c) => {
    const all = await findOrder(token, c, true);
    if (!all.length) notFound();
    const ready = all.filter((r) => r.accepted_at && ["ACCEPTED", "RESCHEDULED"].includes(r.status));
    if (!ready.length) fail("There is nothing to confirm");
    for (const r of ready) await markConfirmed(c, r, null);
  });
}

/** Tells the customer how far their currency order has got. Separate from the status, so the visit workflow is unchanged. */
export function setPrep(user: User, id: number, prep: string) {
  return act(user, id, "request.manage", BOOKED, async (c, r) => {
    if (!r.accepted_at) fail("Accept the order first");
    if (r.type !== "BUY") fail("There is no currency to prepare for a Sell order");
    if (prep !== "PREPARING" && prep !== "READY") fail("Unknown step");
    if (r.prep === prep || r.prep === "READY") fail("That has already been recorded");
    // Being ready starts the shorter guarantee, but never extends the latest time already promised.
    r.rate_expires_at = (await one(
      `update customer_requests set prep=$2, updated_at=now(),
         rate_expires_at = case when $2='READY' then least(rate_expires_at, now() + rate_ready_hours * interval '1 hour') else rate_expires_at end
       where id=$1 returning rate_expires_at`, [id, prep], c)).rate_expires_at;
    r.prep = prep;
    await setStatus(c, r, user, r.status, prep === "READY" ? "Currency ready to collect" : "Currency being prepared");
    if (prep === "READY") await queueEmail(c, "order_ready", id, r.customer_email, mailVars(r));
  });
}

export function markArrived(user: User, id: number) {
  return act(user, id, "request.process", BOOKED, async (c, r) => {
    if (!r.accepted_at) fail("Accept the order first");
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
    await notify(c, id, r.branch_id, `Order ${r.reference} cancelled`);
  });
}

export function markNoShow(user: User, id: number) {
  return act(user, id, "request.manage", BOOKED, async (c, r) => {
    if (!r.accepted_at) fail("Only accepted orders can be marked as no-show");
    const due = await one("select $1::timestamp < localtimestamp as past", [r.visit_at], c);
    if (!due.past) fail("The visit time has not passed yet");
    await setStatus(c, r, user, "NO_SHOW");
  });
}

/** Head office: assign an unassigned request, or move one between branches. */
export function assignBranch(user: User, id: number, branchId: number, reason: string) {
  return tx(async (c) => {
    require_(user, "request.route");
    if (!isHeadOffice(user)) fail("Only Head Office can move orders");
    const r = await getRequest(user, id, c, true);
    if (CLOSED.includes(r.status) || SERVING.includes(r.status))
      fail("This order can no longer be moved");
    if (r.branch_id === branchId) fail("It is already at that branch");
    if (!(await one("select 1 from branches where id=$1 and active", [branchId], c))) fail("That branch is not available");
    await c.query("insert into branch_request_assignments(request_id,from_branch_id,to_branch_id,assigned_by,reason) values ($1,$2,$3,$4,$5)",
      [id, r.branch_id, branchId, user.id, reason]);
    // The new branch must accept it again.
    await c.query("update customer_requests set branch_id=$2, assigned_staff_id=null, accepted_by=null, accepted_at=null, prep='NONE' where id=$1", [id, branchId]);
    r.branch_id = branchId;
    await setStatus(c, r, user, "PENDING_REVIEW", `Assigned by Head Office. ${reason}`);
    await notify(c, id, branchId, `Order ${r.reference} assigned to your branch`);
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
