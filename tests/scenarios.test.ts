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
const submit = ({ currency = "EUR", amount = "500", shownRate, ...o }: any = {}) => R.submitRequest({
  type: "BUY", lines: [{ currency, amount, shownRate }] as { currency: string; amount: string; shownRate?: string }[], branchId: londonId, date: day, time: "11:00",
  name: "Jane Doe", email: `c${Math.random().toString(36).slice(2)}@example.com`, phone: "07700 900123", ip: Math.random().toString(), ...o,
});
const saveRate = (currency: string, mid: string, visible?: boolean) => A.saveRates(boss, [{ currency, mid, buy: "2.5", sell: "2.5", visible }]);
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
  assert.match(inbox.at(-1)!, /Your Access Bureau Currency Exchange Order Received/);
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
  // the guarantee has ended and the rate moves between request and visit
  await pool().query("update customer_requests set rate_expires_at=now() - interval '1 minute' where id=$1", [id]);
  await saveRate("EUR", "1.20");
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
  await assert.rejects(auth.login("manager.liverpool@example.com", "Demo-password-1", "head-office", "192.0.2.1"), /cannot sign in/);
  assert.ok(await auth.login("manager.liverpool@example.com", "Demo-password-1", "branch", "192.0.2.1"));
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

const attempt = (email: string, password: string, ip: string) =>
  auth.login(email, password, "branch", ip).then(() => "in", (e) => e.message as string);
const count = (list: string[], re: RegExp) => list.filter((m) => re.test(m)).length;

test("login limit holds against parallel guesses, only for that visitor, and ends after 15 minutes", async () => {
  const email = "staff.victoria@example.com", attacker = "192.0.2.10", office = "192.0.2.11";
  const tries = await Promise.all(Array.from({ length: 20 }, () => attempt(email, "wrong-password", attacker)));
  assert.equal(count(tries, /Incorrect/), 5);
  assert.equal(count(tries, /Too many/), 15);
  assert.match(await attempt(email, "Demo-password-1", attacker), /Too many/);
  assert.equal(await attempt(email, "Demo-password-1", office), "in"); // not locked out by someone else's guesses
  await pool().query("update rate_limits set resets_at = now() - interval '1 second'");
  assert.match(await attempt(email, "wrong-password", attacker), /Incorrect/);
  assert.equal(await attempt(email, "Demo-password-1", attacker), "in");
});

test("login replies do not show whether an account exists", async () => {
  const replies = async (email: string, ip: string) => {
    const out = []; for (let i = 0; i < 7; i++) out.push(await attempt(email, "wrong-password", ip)); return out;
  };
  assert.deepEqual(await replies("nobody@example.com", "192.0.2.20"), await replies("staff.victoria@example.com", "192.0.2.21"));
});

test("login limits: many accounts from one address, one account from many; good logins are free; a reset clears them", async () => {
  await pool().query("delete from rate_limits");
  for (let i = 0; i < 25; i++) assert.equal(await attempt("staff.liverpool@example.com", "Demo-password-1", "192.0.2.30"), "in");
  const spread = await Promise.all(Array.from({ length: 25 }, (_, i) => attempt(`guess${i}@example.com`, "wrong-password", "192.0.2.30")));
  assert.equal(count(spread, /Incorrect/), 20);

  const email = "staff.victoria@example.com";
  const many = await Promise.all(Array.from({ length: 35 }, (_, i) => attempt(email, "wrong-password", `198.51.100.${i}`)));
  assert.equal(count(many, /Incorrect/), 30);
  assert.match(await attempt(email, "Demo-password-1", "192.0.2.31"), /Too many/);
  await A.resetPassword(boss, (await user(email)).id, "Demo-password-1");
  assert.equal(await attempt(email, "Demo-password-1", "192.0.2.31"), "in");
});

test("orders and messages are limited per address; a refused order does not count", async () => {
  const ip = "192.0.2.40";
  await assert.rejects(submit({ ip, amount: "1" }), /minimum/);
  for (let i = 0; i < 10; i++) await submit({ ip });
  await assert.rejects(submit({ ip }), /Too many orders/);
  assert.ok(await submit({ ip: "192.0.2.41" }));
  const { sendEnquiry } = await import("../src/lib/contact");
  const send = (i: number) => sendEnquiry({ branchId: londonId, name: "Limit Test", email: `limit${i}@example.com`, phone: "", message: "Hello there", ip });
  for (let i = 0; i < 5; i++) await send(i);
  await assert.rejects(send(5), /Too many messages/);
});

test("order tabs: each open order is in exactly one stage, counts match the lists, and branches stay apart", async () => {
  for (const who of [boss, london, bham]) {
    const n = await R.countRequests(who);
    assert.equal(n.open, n.review + n.booked + n.serving);
    assert.equal(n.all, n.open + n.closed);
    for (const view of ["open", "review", "booked", "serving", "closed", "all"] as const)
      assert.equal((await R.listRequests(who, { view })).length, n[view]);
  }
  const [all, l, b] = await Promise.all([boss, london, bham].map((x) => R.countRequests(x)));
  assert.ok(l.all > 0 && all.all >= l.all + b.all);
  assert.ok((await R.listRequests(bham, { q: "AB-REQ" })).every((r) => r.branch_name === "Victoria Street"));
  assert.ok(!R.isView("constructor") && !R.isView("all; drop table x") && R.isView("review"));
});

test("customer emails say order; the wording change keeps text edited by Head Office", async () => {
  const { readFileSync } = await import("node:fs");
  const { TEMPLATES } = await import("../src/lib/email");
  for (const t of Object.values(TEMPLATES)) assert.doesNotMatch(t.subject + t.body, /request/i);
  const before = await one("select subject, body from email_templates where key='info_required'");
  await pool().query("update email_templates set body='Hi! About request {{reference}}: our own words' where key='info_required'");
  await pool().query(readFileSync("db/migrations/005_emails_say_order.sql", "utf8"));
  assert.equal((await one("select body from email_templates where key='info_required'")).body, "Hi! About order {{reference}}: our own words");
  await pool().query("update email_templates set subject=$1, body=$2 where key='info_required'", [before.subject, before.body]);
});

test("rates: only changed fields are saved, all or nothing, and a margin never puts an old rate back on sale", async () => {
  const { STALE } = await import("../src/lib/rates");
  const aud = () => one(`select mid_rate, buy_margin_pct b, sell_margin_pct s, source, ${STALE} stale from exchange_rates where currency='AUD'`);
  const was = await one("select * from exchange_rates where currency='AUD'");
  await pool().query("update exchange_rates set mid_rate=1.9, source='ExchangeRates.dev', updated_at=now() - interval '30 hours' where currency='AUD'");
  await A.saveRates(boss, [{ currency: "AUD", sell: "3.25" }]);
  assert.deepEqual(await aud(), { mid_rate: "1.90000000", b: was.buy_margin_pct, s: "3.250", source: "ExchangeRates.dev", stale: true });
  await A.saveRates(boss, [{ currency: "AUD", mid: "1.95" }]);
  assert.deepEqual(await aud(), { mid_rate: "1.95000000", b: was.buy_margin_pct, s: "3.250", source: "Manual", stale: false });

  await assert.rejects(A.saveRates(boss, [{ currency: "AUD", mid: "2" }, { currency: "EUR", sell: "50" }]), /EUR: enter margins/);
  assert.equal((await aud())!.mid_rate, "1.95000000"); // nothing from a refused save is kept
  for (const mid of ["0", "-1", "1e3", "0x10", "1.123456789", ""]) await assert.rejects(A.saveRates(boss, [{ currency: "AUD", mid }]), /AUD: enter a rate/);
  await assert.rejects(A.saveRates(boss, [{ currency: "ZZZ", mid: "1" }]), /Unknown currency/);
  await assert.rejects(A.saveRates(london, [{ currency: "AUD", mid: "1" }]), /permission/);
  await pool().query("update exchange_rates set mid_rate=$1, buy_margin_pct=$2, sell_margin_pct=$3, source=$4, updated_at=now() where currency='AUD'", [was.mid_rate, was.buy_margin_pct, was.sell_margin_pct, was.source]);
});

test("the visitor's address cannot be faked with a header", async () => {
  const { visitorIp } = await import("../src/lib/limits");
  assert.equal(visitorIp("1.1.1.1, 203.0.113.9", 1), "203.0.113.9"); // 1.1.1.1 was typed in by the visitor
  assert.equal(visitorIp("1.1.1.1, 203.0.113.9, 10.0.0.1", 2), "203.0.113.9");
  assert.equal(visitorIp("203.0.113.9", 2), "203.0.113.9");
  assert.equal(visitorIp("::ffff:203.0.113.9", 1), "203.0.113.9");
  assert.equal(visitorIp("2001:db8:1:2:3:4:5:6", 1), visitorIp("2001:0db8:1:2::9", 1));
  assert.notEqual(visitorIp("2001:db8:1:2::1", 1), visitorIp("2001:db8:1:3::1", 1));
  assert.equal(visitorIp("::1", 1), "0:0:0:0::/64");
  for (const bad of [null, "", "nonsense"]) assert.equal(visitorIp(bad, 1), "unknown");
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
  const e = { branchId: londonId, name: "Visitor", email: "visitor@example.org", phone: "", message: "Do you have yen?", ip: "192.0.2.50" };
  for (let i = 0; i < 3; i++) await sendEnquiry(e);
  await assert.rejects(sendEnquiry(e), /Too many/);
  const sent = await rows("select to_email from email_notifications where template_key='website_enquiry' and body like '%visitor@example.org%'");
  assert.deepEqual([sent.length, ...new Set(sent.map((m) => m.to_email))], [3, "liverpool@example.com"]);
});

const inHours = (n: number) => `now() + interval '${n} hours'`;
const SET = { buyReady: "24", buyMax: "72", sell: "48", minOrder: "250" };
const setMid = (mid: string) => saveRate("EUR", mid);

test("a guaranteed rate survives a rate change, but only for the amount ordered", async () => {
  await setMid("1.20");
  const r = await submit();
  const q = await one("select *, rate_expires_at between now() + interval '71 hours' and now() + interval '73 hours' ok from customer_requests where id=$1", [r.id]);
  assert.ok(q.ok);
  assert.equal(q.quoted_gbp, "427.35");      // 500 / (1.20 less 2.5%)
  await setMid("1.10");
  await R.accept(london, r.id);
  await R.markArrived(staff, r.id);
  await R.verifyCustomer(staff, r.id, "Passport", "2222", true);
  const start = { fee: "0", method: "CASH", customerAgreed: false };
  await assert.rejects(T.startTransaction(staff, r.id, { ...start, amount: "500", shownRate: await shownRate("BUY") }), /rate has just changed/);
  await assert.rejects(T.startTransaction(staff, r.id, { ...start, amount: "600", shownRate: q.quoted_rate }), /covers up to/);
  await T.startTransaction(staff, r.id, { ...start, amount: "500", shownRate: q.quoted_rate });
  const t = await one("select * from exchange_transactions where request_id=$1", [r.id]);
  assert.deepEqual([t.gbp_amount, t.margin_gbp], ["427.35", "-27.20"]);  // the business carries the rate move
  await setMid("1.20");
});

test("orders: the server prices them, enforces the minimum and collection times, and a time is optional", async () => {
  await assert.rejects(submit({ shownRate: "99" }), /rate has just changed/);
  await assert.rejects(submit({ amount: "100" }), /minimum online order is £250/);
  await assert.rejects(submit({ time: "03:00" }), /not open/);
  await assert.rejects(submit({ time: "" }), /valid visit/);
  const r = await submit({ date: "", time: "" });
  await R.accept(london, r.id);
  assert.match((await one("select body from email_notifications where request_id=$1 and template_key='request_accepted'", [r.id])).body, /No time chosen/);
  await A.saveOrderSettings(boss, { ...SET, buyReady: "0", minOrder: "0" });
  const free = await submit({ amount: "20" });
  assert.equal((await one("select rate_expires_at x from customer_requests where id=$1", [free.id])).x, null);
  await assert.rejects(A.saveOrderSettings(london, SET), /permission/);
  await A.saveOrderSettings(boss, SET);
});

test("customer can follow an order until it is ready", async () => {
  const r = await submit();
  const at = async () => { const s = R.trackSteps((await R.findOrder(r.token))[0]); return s.steps[s.at]; };
  assert.equal(await at(), "Received");
  await assert.rejects(R.setPrep(london, r.id, "READY"), /Not possible/);
  await R.accept(london, r.id);
  assert.equal(await at(), "Confirmed");
  await assert.rejects(R.setPrep(bham, r.id, "PREPARING"), /Not found/);
  await R.setPrep(staff, r.id, "PREPARING");
  assert.equal(await at(), "Being prepared");
  await R.setPrep(staff, r.id, "READY");
  await assert.rejects(R.setPrep(staff, r.id, "READY"), /already/);
  assert.equal(await at(), "Ready to collect");
  const mail = await one("select body from email_notifications where request_id=$1 and template_key='order_ready'", [r.id]);
  assert.match(mail.body, /ready to collect/);
  assert.match(mail.body, /guaranteed until/);
  const received = await one("select body from email_notifications where request_id=$1 and template_key='request_received'", [r.id]);
  assert.ok(received.body.includes(`/confirm/${r.token}`) && !/\{\{/.test(received.body));
  const sell = await submit({ type: "SELL" });
  await R.accept(london, sell.id);
  await assert.rejects(R.setPrep(london, sell.id, "READY"), /no currency to prepare/);
});

test("ExchangeRates.dev: live rates first, daily as backup, bad or old data is not used", async () => {
  const { syncRates } = await import("../src/lib/rates");
  const { publicRates } = await import("../src/lib/public");
  process.env.EXCHANGERATES_KEY = "test-key";
  const seen: string[] = [];
  const api = (daily: object, live: object | null, liveAge = 0) => (async (url: string, init: any) => {
    seen.push(url); assert.equal(init.headers["X-API-Key"], "test-key");
    if (url.includes("/live/") && !live) return new Response(JSON.stringify({ success: false, error: { code: "live_feed_unavailable" } }), { status: 503 });
    return new Response(JSON.stringify({ success: true, data: { base: "GBP", as_of: new Date(Date.now() - liveAge).toISOString(), rates: url.includes("/live/") ? live : daily } }));
  }) as unknown as typeof fetch;
  const mid = async (c: string) => Number((await one("select mid_rate from exchange_rates where currency=$1", [c])).mid_rate);

  await syncRates(api({ EUR: 1.15, JMD: 200 }, { EUR: 1.16 }));
  assert.deepEqual([await mid("EUR"), await mid("JMD")], [1.16, 200]);
  assert.ok(seen.every((u) => u.startsWith("https://api.exchangerates.dev/v1/rates/")));
  await syncRates(api({ EUR: 1.15 }, null));
  assert.equal(await mid("EUR"), 1.15);
  await syncRates(api({ EUR: 1.14 }, { EUR: 1.3 }, 5 * 3600_000));
  assert.equal(await mid("EUR"), 1.14);
  await syncRates(api({ EUR: 11.4, JMD: 201 }, null));                 // a misplaced decimal point
  assert.deepEqual([await mid("EUR"), await mid("JMD")], [1.14, 201]);
  assert.match((await one("select detail from rate_sync_log order by id desc limit 1")).detail, /EUR/);

  await pool().query(`update exchange_rates set updated_at=${inHours(-25)} where currency='EUR'`);
  await assert.rejects(submit(), /paused/);
  assert.ok(!(await publicRates()).some((r) => r.code === "EUR"));
  await setMid("1.20");                                                // typing it in by hand puts it back on sale
  await submit();
});

test("setup can be run again on a live database without changing it", async () => {
  await A.saveOrderSettings(boss, { ...SET, sell: "12" });
  await setupDatabase({});
  assert.deepEqual(await rows("select name from schema_migrations order by name"), [{ name: "001_rates_and_ordering.sql" }, { name: "002_multi_currency_orders.sql" }, { name: "003_branch_map_position.sql" }, { name: "004_rate_limits.sql" }, { name: "005_emails_say_order.sql" }]);
  assert.equal((await one("select value from settings where key='sell_lock_hours'")).value, "12");
  await A.saveOrderSettings(boss, SET);
});

test("opening hours and calculator", async () => {
  const { parseHours, slotsFor } = await import("../src/lib/hours");
  const { gbpFor, foreignFor } = await import("../src/lib/pricing");
  const h = parseHours("Mon - Fri: 08:00 - 19:00 | Saturday: 09:15 - 17:00 | Sunday: closed")!;
  assert.deepEqual(slotsFor(h, "2027-01-03"), []);                      // Sunday
  assert.equal(slotsFor(h, "2027-01-02")[0], "09:30");
  assert.equal(slotsFor(h, "2027-01-04").at(-1), "18:30");
  assert.equal(parseHours("Open most days"), null);
  assert.deepEqual([gbpFor("500", "1.17"), foreignFor("100", "1.17"), gbpFor("abc", "1.17"), gbpFor("0", "1.17")], ["427.35", "117.00", "", ""]);
});

const line = (currency: string, amount: string) => ({ currency, amount });

test("an order can hold up to four currencies, each served on its own", async () => {
  const lines = [line("EUR", "200"), line("USD", "300")];           // each is under the minimum, together they are over
  const r = await submit({ lines });
  const all = await R.findOrder(r.token);
  assert.deepEqual(all.map((x) => [x.reference, x.currency]), [[r.reference, "EUR"], [`${r.reference}-2`, "USD"]]);
  const mails = await rows("select body from email_notifications e join customer_requests q on q.id=e.request_id where q.lead_id=$1", [r.id]);
  assert.equal(mails.length, 1);
  assert.match(mails[0].body, /200\.00 EUR \+ 300\.00 USD/);
  const sum = all.reduce((s, x) => s + Math.round(Number(x.quoted_gbp) * 100), 0) / 100;
  assert.ok(mails[0].body.includes(`£${sum.toFixed(2)}`));
  assert.equal((await R.findOrder(all[1].confirm_token)).length, 2);  // either link opens the whole order
  await R.accept(london, all[0].id);
  assert.equal(await status(all[1].id), "NEW");                       // the branch can accept one and refuse the other
  await R.accept(london, all[1].id);
  await R.confirmByToken(r.token);
  assert.deepEqual([await status(all[0].id), await status(all[1].id)], ["CUSTOMER_CONFIRMED", "CUSTOMER_CONFIRMED"]);
  await assert.rejects(R.getRequest(bham, all[1].id), /Not found/);

  await assert.rejects(submit({ lines: [line("EUR", "300"), line("EUR", "300")] }), /only be added once/);
  await assert.rejects(submit({ lines: ["EUR", "USD", "AUD", "CAD", "BRL"].map((c) => line(c, "300")) }), /up to 4/);
  await assert.rejects(submit({ lines: [] }), /Add a currency/);
  await saveRate("USD", "1.3", false);
  await assert.rejects(submit({ lines: [line("USD", "900")] }), /not available online/);
  await saveRate("USD", "1.3", true);
});

test("guarantee: Buy runs from when the order is ready, Sell from ordering", async () => {
  const left = async (id: number) => Number((await one("select round(extract(epoch from rate_expires_at - now())/3600) h from customer_requests where id=$1", [id])).h);
  const buy = await submit(), sell = await submit({ type: "SELL" });
  assert.deepEqual([await left(buy.id), await left(sell.id)], [72, 48]);
  await R.accept(london, buy.id);
  await R.setPrep(london, buy.id, "READY");
  assert.equal(await left(buy.id), 24);
  const late = await submit();                                        // ready just before the longest hold ends
  await R.accept(london, late.id);
  await pool().query("update customer_requests set rate_expires_at=now() + interval '2 hours' where id=$1", [late.id]);
  await R.setPrep(london, late.id, "READY");
  assert.equal(await left(late.id), 2);
});

test("a branch's map position is saved as a pair, by Head Office only", async () => {
  const b = await one("select * from branches where id=$1", [londonId]);
  const save = (latitude: string, longitude: string, by = boss) => A.saveBranch(by, londonId,
    { code: b.code, name: b.name, address: b.address, phone: b.phone, email: b.email, hours: b.opening_hours, active: true, managerId: b.manager_id, latitude, longitude });
  await assert.rejects(save("51.5", ""), /both latitude and longitude/);
  await assert.rejects(save("91", "0"), /map position/);
  await assert.rejects(save("51.5", "west"), /map position/);
  await assert.rejects(save("51.5", "-0.1", london), /permission|Head Office/i);
  await save("51.5", "-0.1");
  assert.deepEqual(await one("select latitude, longitude from branches where id=$1", [londonId]), { latitude: "51.500000", longitude: "-0.100000" });
  await save("", "");
  assert.equal((await one("select latitude from branches where id=$1", [londonId])).latitude, null);
});
