import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to an EMPTY throwaway database: the tests wipe it");
process.env.DATABASE_URL = url;

const { pool, one, rows } = await import("../src/lib/db");
const { setupDatabase } = await import("../src/lib/seed");
const auth = await import("../src/lib/auth");
const R = await import("../src/lib/requests");
const T = await import("../src/lib/transactions");
const A = await import("../src/lib/admin");
const { dashboard } = await import("../src/lib/dashboard");
const { processEmailQueue, defaultTransport } = await import("../src/lib/email");

const inbox: string[] = [];
const smtp = new SMTPServer({
  authOptional: true, disabledCommands: ["STARTTLS", "AUTH"],
  onData(stream, _s, done) { let d = ""; stream.on("data", (x) => (d += x)); stream.on("end", () => { inbox.push(d); done(); }); },
});

type User = Awaited<ReturnType<typeof auth.loadUser>> & {};
const user = async (email: string) => (await auth.loadUser((await one("select id from branch_users where email=$1", [email])).id))!;
let boss: User, london: User, bham: User, staff: User, londonId: number, bhamId: number;
const day = new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 10);
const submit = (o: object = {}) => R.submitRequest({
  type: "BUY", currency: "EUR", amount: "500", branchId: londonId, date: day, time: "11:00",
  name: "Jane Doe", email: `c${Math.random().toString(36).slice(2)}@example.com`, phone: "07700 900123", ...o,
});
const status = async (id: number) => (await one("select status from customer_requests where id=$1", [id])).status;
const shownRate = async (type: "BUY" | "SELL") => (await (await import("../src/lib/rates")).currentRate("EUR", type)).rate;

before(async () => {
  await pool().query("drop schema public cascade; create schema public");
  await setupDatabase({ adminEmail: "boss@example.com", adminPassword: "Super-secret-1", demo: true });
  boss = await user("boss@example.com");
  london = await user("manager.liverpool@example.com");
  staff = await user("staff.liverpool@example.com");
  bham = await user("manager.victoria@example.com");
  londonId = london.branch_id!; bhamId = bham.branch_id!;
  await new Promise<void>((r) => smtp.listen(2525, r));
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: "2525" });
});
after(async () => { smtp.close(); await pool().end(); });

let id: number;
test("1: request is saved, branch notified, confirmation email sent", async () => {
  const r = await submit(); id = r.id;
  assert.match(r.reference, /^AB-REQ-\d{4}-00001$/);
  for (const u of [london, staff, boss])
    assert.ok(await one("select 1 from system_notifications where user_id=$1 and request_id=$2", [u.id, id]));
  assert.equal(await one("select 1 from system_notifications where user_id=$1", [bham.id]), undefined);
  await processEmailQueue(await defaultTransport());
  assert.match(inbox.at(-1)!, /Your Access Bureau Currency Exchange Request Received/);
});

test("2: manager accepts; customer gets branch and visit details", async () => {
  await R.accept(london, id);
  assert.equal(await status(id), "ACCEPTED");
  const mail = await one("select * from email_notifications where request_id=$1 and template_key='request_accepted'", [id]);
  assert.match(mail.body, /57 Liverpool Street/);
  assert.match(mail.body, /at 11:00/);
  assert.match(mail.body, /\/confirm\//);
});

test("3-5: arrive, verify, transact, complete, thank-you once", async () => {
  await R.markArrived(staff, id);
  await assert.rejects(T.startTransaction(staff, id, { amount: "500", fee: "0", method: "CASH", shownRate: await shownRate("BUY"), customerAgreed: false }), /Not possible/);
  await R.verifyCustomer(staff, id, "Passport", "1234", true);
  // rate moves between request and visit
  await A.saveRate(boss, "EUR", "1.20", "2.5", "2.5");
  const rate = await shownRate("BUY");
  const start = { amount: "500", fee: "3", method: "CASH", shownRate: rate, customerAgreed: false };
  await assert.rejects(T.startTransaction(staff, id, start), /customer must agree/);
  await T.startTransaction(staff, id, { ...start, customerAgreed: true });
  const t = await one("select * from exchange_transactions where request_id=$1", [id]);
  assert.equal(t.gbp_amount, "430.35");   // 500 / 1.17 = 427.35, plus £3 fee
  assert.equal(t.margin_gbp, "13.68");    // 427.35 - 500/1.20 (416.67) + 3

  await assert.rejects(T.completeTransaction(staff, id, true), /Not possible/);
  await assert.rejects(T.recordPayment(staff, id, { direction: "OUT", amount: "500", confirmed: true, method: "CASH" }), /first/);
  await assert.rejects(T.recordPayment(staff, id, { direction: "IN", amount: "400", confirmed: true, method: "CASH" }), /exactly/);
  await T.recordPayment(staff, id, { direction: "IN", amount: t.gbp_amount, confirmed: true, method: "CASH" });
  await assert.rejects(T.completeTransaction(staff, id, true), /Both/);
  // the database refuses too, even if application code were wrong
  await assert.rejects(pool().query("update exchange_transactions set state='COMPLETED' where id=$1", [t.id]), /must be confirmed/);
  await T.recordPayment(staff, id, { direction: "OUT", amount: "500", confirmed: true, method: "CASH" });
  await T.completeTransaction(staff, id, true);
  await assert.rejects(T.completeTransaction(staff, id, true), /Not possible/);

  assert.equal(await status(id), "COMPLETED");
  for (const u of [london, boss]) {
    const d = await dashboard(u);
    assert.equal(d.today!["GBP received"], "430.35");
    assert.equal(d.today!["Estimated gross margin (GBP)"], "13.68");
    assert.equal(d.currencies[0].issued, "500.00");
  }
  assert.equal((await dashboard(bham)).today!["GBP received"], "0.00");
  const thanks = await rows("select * from email_notifications where request_id=$1 and template_key='thank_you'", [id]);
  assert.equal(thanks.length, 1);
  await processEmailQueue(await defaultTransport());
  assert.ok(inbox.some((m) => m.includes("Thank You for Choosing Access Bureau!")));
  assert.ok((await one("select sent_at from email_notifications where id=$1", [thanks[0].id])).sent_at);
});

test("6: Head Office sees full history across branches", async () => {
  const other = await submit({ branchId: bhamId, type: "SELL" });
  const all = await R.listRequests(boss);
  assert.ok(all.some((r) => r.id === id) && all.some((r) => r.id === other.id));
  const h = await rows("select new_status from request_status_history where request_id=$1 order by id", [id]);
  assert.deepEqual(h.map((x) => x.new_status), ["NEW", "ACCEPTED", "CUSTOMER_ARRIVED", "VERIFICATION", "PROCESSING", "AWAITING_HANDOVER", "COMPLETED"]);
});

test("7: another branch cannot read or change anything", async () => {
  const t = await one("select id from exchange_transactions where request_id=$1", [id]);
  await assert.rejects(R.getRequest(bham, id), /Not found/);
  for (const attempt of [
    () => R.accept(bham, id), () => R.cancel(bham, id, "x"), () => R.markArrived(bham, id), () => R.contactCustomer(bham, id, "hi"),
    () => R.assignStaff(bham, id, bham.id), () => T.reverseTransaction(bham, t.id, "x"),
    () => A.resetPassword(bham, staff.id, "Another-pass-1"), () => A.setUserActive(bham, london.id, false),
  ]) await assert.rejects(attempt, /Not found/);
  assert.ok((await R.listRequests(bham)).every((r) => r.branch_name === "Victoria Street"));
  assert.ok((await A.listUsers(bham)).every((u) => u.branch_id === bhamId));
  await assert.rejects(R.assignBranch(bham, id, bhamId, "steal"), /permission/);
  await assert.rejects(A.createUser(bham, { name: "x", email: "x@example.com", password: "Password-123", role: "SUPER_ADMIN", branchId: null }), /cannot create/);
  // wrong sign-in page is refused
  await assert.rejects(auth.login("manager.liverpool@example.com", "Demo-password-1", "head-office"), /cannot sign in/);
  assert.ok(await auth.login("manager.liverpool@example.com", "Demo-password-1", "branch"));
});

test("8: records are append-only; corrections are reversals", async () => {
  const t = await one("select id from exchange_transactions where request_id=$1", [id]);
  for (const sql of [
    "update exchange_transactions set gbp_amount=1", "delete from exchange_transactions",
    "delete from transaction_payments", "update request_status_history set comment='x'",
    "delete from transaction_audit_logs", "delete from staff_activity_logs",
  ]) await assert.rejects(pool().query(sql), /append-only|cannot be/);
  await assert.rejects(T.reverseTransaction(staff, t.id, "oops"), /permission/);
  await T.reverseTransaction(london, t.id, "Keyed in error");
  await assert.rejects(T.reverseTransaction(london, t.id, "again"), /Already/);
  const d = await dashboard(london);
  assert.equal(d.today!["Completed value (GBP)"], "0.00");
  assert.equal(d.today!["Buy transactions"], 0);
  const till = await rows("select currency, received-paid net from branch_daily_cash_records where branch_id=$1", [londonId]);
  assert.ok(till.every((x) => Number(x.net) === 0));
  const n = await one("select (select count(*) from cash_collection_records)::int c, (select count(*) from currency_handover_records)::int h, (select count(*) from transaction_audit_logs)::int a");
  assert.deepEqual(n, { c: 2, h: 2, a: 5 });
});

test("sell flow, unassigned routing, customer confirmation, refund on void", async () => {
  const r = await submit({ type: "SELL", branchId: null });
  await assert.rejects(R.getRequest(london, r.id), /Not found/);
  await assert.rejects(R.accept(boss, r.id), /Assign/);
  await R.assignBranch(boss, r.id, londonId, "nearest");
  await R.accept(london, r.id);
  const { confirm_token } = await one("select confirm_token from customer_requests where id=$1", [r.id]);
  await R.confirmByToken(confirm_token);
  await assert.rejects(R.confirmByToken(confirm_token), /nothing to confirm/);
  await R.markArrived(staff, r.id);
  await R.verifyCustomer(staff, r.id, "Passport", "9999", true);
  await T.startTransaction(staff, r.id, { amount: "500", fee: "2", method: "CASH", shownRate: await shownRate("SELL"), customerAgreed: true });
  const t = await one("select * from exchange_transactions where request_id=$1", [r.id]);
  assert.ok(Number(t.margin_gbp) > 2 && Number(t.gbp_amount) < 500 / 1.2);
  await T.recordPayment(staff, r.id, { direction: "IN", amount: "500", confirmed: true, method: "CASH" });
  assert.equal(await status(r.id), "AWAITING_PAYMENT");
  await assert.rejects(T.voidTransaction(staff, r.id, "changed mind"), /permission/);
  await T.voidTransaction(london, r.id, "changed mind");
  assert.equal(await status(r.id), "CANCELLED");
});

test("assigned staff, validation, mail outage and retry", async () => {
  const r = await submit();
  await R.assignStaff(london, r.id, london.id);
  await assert.rejects(R.accept(staff, r.id), /another member/);
  await assert.rejects(submit({ date: "2020-01-01" }), /future/);
  await assert.rejects(submit({ date: "2027-02-31" }), /valid visit/);
  await assert.rejects(submit({ amount: "-5" }), /amount/);
  const down = async () => { throw new Error("connection refused"); };
  const queued = await submit();             // succeeds although mail is down
  for (let i = 0; i < 5; i++) {
    await pool().query("update email_notifications set next_attempt_at=now() where status='QUEUED'");
    await processEmailQueue(down, 100);
  }
  assert.equal((await one("select status from email_notifications where request_id=$1", [queued.id])).status, "FAILED");
  assert.ok(await one("select 1 from system_notifications where title like 'Email delivery failed%'"));
});

test("lockout holds against parallel guesses and resets after it expires", async () => {
  const email = "staff.victoria@example.com";
  const bad = () => auth.login(email, "wrong-password", "branch").then(() => "in", (e) => e.message);
  await Promise.all(Array.from({ length: 20 }, bad));
  await assert.rejects(auth.login(email, "Demo-password-1", "branch"), /Too many/);
  await pool().query("update branch_users set locked_until = now() - interval '1 second' where email=$1", [email]);
  await bad();
  assert.ok(await auth.login(email, "Demo-password-1", "branch"));
});

test("accepted bookings cannot be rejected; card money stays out of cash records", async () => {
  const r = await submit();
  await R.accept(london, r.id);
  await R.reschedule(london, r.id, day, "12:00", "");
  await assert.rejects(R.reject(london, r.id, "x"), /already accepted/);
  await assert.rejects(R.requestInfo(london, r.id, "x"), /already accepted/);
  await R.markArrived(staff, r.id);
  await R.verifyCustomer(staff, r.id, "Passport", "1111", true);
  await T.startTransaction(staff, r.id, { amount: "100", fee: "0", method: "CARD", shownRate: await shownRate("BUY"), customerAgreed: true });
  const t = await one("select * from exchange_transactions where request_id=$1", [r.id]);
  await T.recordPayment(staff, r.id, { direction: "IN", amount: t.gbp_amount, confirmed: true, method: "CARD" });
  assert.equal(await one(
    "select 1 from cash_collection_records c join transaction_payments p on p.id=c.payment_id where p.transaction_id=$1", [t.id]), undefined);
});

test("Google reviews are read with attribution, and a Google outage is harmless", async () => {
  const { googleReviews } = await import("../src/lib/reviews");
  const ok = async () => new Response(JSON.stringify({ rating: 4.5, userRatingCount: 12, reviews: [
    { rating: 2, text: { text: "Slow" }, authorAttribution: { displayName: "A Person", uri: "https://example.com/a" } }] }));
  const a = await googleReviews(ok as typeof fetch, "key");
  assert.equal(a.reviews.length, 2);
  assert.equal(a.reviews[0].author, "A Person");
  assert.equal(a.listings[0].count, 12);
  const b = await googleReviews((async () => new Response("no", { status: 403 })) as typeof fetch, "key");
  assert.deepEqual([b.reviews.length, b.listings.length], [0, 2]);
});

test("website enquiry goes only to the branch, and is rate limited", async () => {
  const { sendEnquiry } = await import("../src/lib/contact");
  const e = { branchId: londonId, name: "Visitor", email: "visitor@example.org", phone: "", message: "Do you have yen?" };
  for (let i = 0; i < 3; i++) await sendEnquiry(e);
  await assert.rejects(sendEnquiry(e), /Too many/);
  const sent = await rows("select to_email from email_notifications where template_key='website_enquiry'");
  assert.deepEqual([sent.length, ...new Set(sent.map((m) => m.to_email))], [3, "liverpool@example.com"]);
});
