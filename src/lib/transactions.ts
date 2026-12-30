import Decimal from "decimal.js";
import type pg from "pg";
import { one, rows, tx } from "./db";
import { fail, notFound } from "./errors";
import { User, require_, can, logActivity } from "./auth";
import { act, setStatus, notify, mailVars, fmtVisit } from "./requests";
import { queueEmail } from "./email";
import { price, rateFor } from "./rates";

const METHODS = ["CASH", "CARD", "BANK_TRANSFER"];
const money = (s: string, label: string, zero = false) => {
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s) || (!zero && Number(s) <= 0)) fail(`Enter a valid ${label}`);
  return new Decimal(s).toFixed(2);
};

async function audit(c: pg.PoolClient, txId: number, user: User, action: string, detail: object = {}) {
  await c.query("insert into transaction_audit_logs(transaction_id,user_id,action,detail) values ($1,$2,$3,$4)",
    [txId, user.id, action, JSON.stringify(detail)]);
}
const openTx = async (c: pg.PoolClient, requestId: number) =>
  (await one("select * from exchange_transactions where request_id=$1 and state='OPEN' and reverses_id is null for update", [requestId], c))
  ?? fail("No transaction is open");

export interface StartInput {
  amount: string; fee: string; method: string; notes?: string;
  shownRate: string;          // the rate the member of staff saw on screen
  overrideRate?: string; customerAgreed: boolean;
}

export function startTransaction(user: User, id: number, i: StartInput) {
  return act(user, id, "request.process", ["VERIFICATION"], async (c, r) => {
    const amount = money(i.amount, "amount");
    const fee = money(i.fee || "0", "fee", true);
    if (!METHODS.includes(i.method)) fail("Choose a payment method");
    const cur = await rateFor(r, c);
    if (cur.locked && !i.overrideRate && new Decimal(amount).gt(r.amount))
      fail(`The guaranteed rate covers up to ${r.amount} ${r.currency}. Use a new request for the extra currency`);
    if (!new Decimal(i.shownRate || 0).eq(cur.rate)) fail("The rate has just changed. Check the new rate and submit again");
    let rate = cur.rate;
    if (i.overrideRate) {
      require_(user, "rate.override");
      if (!/^\d{1,8}(\.\d{1,8})?$/.test(i.overrideRate)) fail("Enter a valid rate");
      rate = new Decimal(i.overrideRate).toFixed(8);
      if (new Decimal(rate).minus(cur.rate).abs().div(cur.rate).gt(0.05)) fail("An override must be within 5% of the current rate");
    }
    const changed = !new Decimal(rate).eq(r.quoted_rate);
    if (changed && !i.customerAgreed)
      fail(`The rate has changed from ${r.quoted_rate} to ${rate}. The customer must agree before you proceed`);
    const p = price(r.type, amount, rate, cur.mid, fee);
    const t = await one(
      `insert into exchange_transactions(reference,request_id,branch_id,type,currency,requested_amount,foreign_amount,rate,mid_rate,
         fee_gbp,gbp_amount,margin_gbp,payment_method,rate_change_confirmed,internal_notes,staff_id)
       values ('AB-TXN-' || to_char(now(),'YYYY') || '-' || lpad(nextval('transaction_ref_seq')::text,5,'0'),
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id, reference`,
      [id, r.branch_id, r.type, r.currency, r.amount, amount, rate, cur.mid, fee, p.gbp, p.margin, i.method,
        changed && i.customerAgreed, i.notes ?? "", user.id], c);
    await audit(c, t.id, user, "started", { rate, quoted: r.quoted_rate, amount, gbp: p.gbp, override: !!i.overrideRate });
    await setStatus(c, r, user, "PROCESSING", t.reference);
    await queueEmail(c, "transaction_started", id, r.customer_email, mailVars(r));
  });
}

export function sendPaymentInstructions(user: User, id: number, message: string) {
  return act(user, id, "request.process", ["PROCESSING"], async (c, r) => {
    const t = await openTx(c, id);
    if (r.type !== "BUY") fail("The customer does not pay on a Sell transaction");
    await setStatus(c, r, user, "AWAITING_PAYMENT");
    await queueEmail(c, "payment_instructions", id, r.customer_email, mailVars(r, { gbp: t.gbp_amount, message }));
  });
}

/** What must be collected (IN) and handed over (OUT). */
export function legs(t: any) {
  const gbp = { currency: "GBP", amount: t.gbp_amount as string };
  const fx = { currency: t.currency as string, amount: t.foreign_amount as string };
  return t.type === "BUY" ? { IN: gbp, OUT: fx } : { IN: fx, OUT: gbp };
}

async function insertPayment(
  c: pg.PoolClient, t: any, user: User, direction: "IN" | "OUT", currency: string, amount: string,
  method: string, externalRef: string, evidence: string,
) {
  const p = await one(
    `insert into transaction_payments(transaction_id,direction,currency,amount,method,external_ref,evidence_note,confirmed_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [t.id, direction, currency, amount, method, externalRef, evidence, user.id], c);
  // Card and bank payments live only in transaction_payments. The records below are for physical cash.
  if (method !== "CASH") return;
  const table = direction === "IN" ? "cash_collection_records" : "currency_handover_records";
  await c.query(`insert into ${table}(payment_id,branch_id,currency,amount) values ($1,$2,$3,$4)`, [p.id, t.branch_id, currency, amount]);
  await c.query(
    `insert into branch_daily_cash_records as d (branch_id,day,currency,received,paid)
     values ($1, current_date, $2, $3, $4)
     on conflict (branch_id,day,currency) do update set received = d.received + excluded.received, paid = d.paid + excluded.paid`,
    [t.branch_id, currency, direction === "IN" ? amount : 0, direction === "OUT" ? amount : 0]);
}

export interface PaymentInput { direction: string; amount: string; confirmed: boolean; method: string; externalRef?: string; evidence?: string }

export function recordPayment(user: User, id: number, i: PaymentInput) {
  return act(user, id, "request.process", ["PROCESSING", "AWAITING_PAYMENT", "AWAITING_HANDOVER"], async (c, r) => {
    const t = await openTx(c, id);
    const dir = (i.direction === "IN" || i.direction === "OUT" ? i.direction : fail("Unknown step")) as "IN" | "OUT";
    const want = legs(t)[dir];
    if (!i.confirmed) fail("Tick the box to confirm");
    if (!new Decimal(money(i.amount, "amount")).eq(want.amount)) fail(`The amount must be exactly ${want.amount} ${want.currency}`);
    const done = await rows("select direction from transaction_payments where transaction_id=$1", [t.id], c);
    if (done.some((d) => d.direction === dir)) fail("That has already been recorded");
    if (dir === "OUT" && !done.length) fail("Record what the customer gave you first");
    // Foreign notes are always cash; the GBP side uses the chosen method.
    const method = want.currency === "GBP" ? (METHODS.includes(i.method) ? i.method : fail("Choose a payment method")) : "CASH";
    await insertPayment(c, t, user, dir, want.currency, want.amount, method, i.externalRef ?? "", i.evidence ?? "");
    await audit(c, t.id, user, dir === "IN" ? "money_received" : "money_paid_out", { ...want, method });
    if (dir === "IN") await setStatus(c, r, user, r.type === "BUY" ? "AWAITING_HANDOVER" : "AWAITING_PAYMENT", `Received ${want.amount} ${want.currency}`);
  });
}

export function completeTransaction(user: User, id: number, confirmed: boolean) {
  return act(user, id, "request.process", ["AWAITING_PAYMENT", "AWAITING_HANDOVER"], async (c, r) => {
    const t = await openTx(c, id);
    if (!confirmed) fail("Confirm the summary before completing");
    const n = await one("select count(*)::int n from transaction_payments where transaction_id=$1", [t.id], c);
    if (n.n !== 2) fail("Both the money received and the handover must be confirmed first");
    await c.query("update exchange_transactions set state='COMPLETED', completed_at=now(), completed_by=$2 where id=$1", [t.id, user.id]);
    await audit(c, t.id, user, "completed");
    await setStatus(c, r, user, "COMPLETED", t.reference);
    await notify(c, id, r.branch_id, `Transaction ${t.reference} completed`);
    const now = await one("select localtimestamp::text t", [], c);
    await queueEmail(c, "thank_you", id, r.customer_email,
      mailVars(r, { transaction: t.reference, date: fmtVisit(now.t) }), `thank_you:${id}`);
  });
}

/** Abandon an unfinished transaction. If money was already taken, the refund is recorded. */
export function voidTransaction(user: User, id: number, reason: string) {
  return act(user, id, "request.process", ["PROCESSING", "AWAITING_PAYMENT", "AWAITING_HANDOVER"], async (c, r) => {
    const t = await openTx(c, id);
    if (!reason.trim()) fail("Give a reason");
    const paid = await rows("select * from transaction_payments where transaction_id=$1", [t.id], c);
    if (paid.length === 2) fail("Money has moved both ways. Complete it, then use a reversal");
    if (paid.length) {
      require_(user, "transaction.reverse");
      const p = paid[0];
      await insertPayment(c, t, user, "OUT", p.currency, p.amount, p.method, "", `Refund: ${reason}`);
    }
    await c.query("update exchange_transactions set state='VOID', reversal_reason=$2 where id=$1", [t.id, reason]);
    await audit(c, t.id, user, "voided", { reason, refunded: paid.length > 0 });
    await setStatus(c, r, user, "CANCELLED", reason);
    await queueEmail(c, "cancelled", id, r.customer_email, mailVars(r, { message: reason }));
    await notify(c, id, r.branch_id, `Transaction cancelled for ${r.reference}`);
  });
}

/** Correct a completed transaction by adding an equal and opposite entry. The original is never touched. */
export function reverseTransaction(user: User, txId: number, reason: string) {
  return tx(async (c) => {
    require_(user, "transaction.reverse");
    const t = (await one(
      "select * from exchange_transactions where id=$1 and ($2::int is null or branch_id=$2) for update",
      [txId, user.branch_id], c)) ?? notFound();
    if (!can(user, "request.view")) notFound();
    if (t.state !== "COMPLETED" || t.reverses_id) fail("Only a completed transaction can be reversed");
    if (await one("select 1 from exchange_transactions where reverses_id=$1", [txId], c)) fail("Already reversed");
    if (!reason.trim()) fail("Give a reason");
    const neg = (v: string) => new Decimal(v).neg().toFixed(2);
    const rev = await one(
      `insert into exchange_transactions(reference,request_id,branch_id,type,currency,requested_amount,foreign_amount,rate,mid_rate,
         fee_gbp,gbp_amount,margin_gbp,payment_method,staff_id,state,reverses_id,reversal_reason,completed_at,completed_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'COMPLETED',$15,$16,now(),$14) returning id`,
      [`${t.reference}-REV`, t.request_id, t.branch_id, t.type, t.currency, t.requested_amount, neg(t.foreign_amount), t.rate,
        t.mid_rate, neg(t.fee_gbp), neg(t.gbp_amount), neg(t.margin_gbp), t.payment_method, user.id, t.id, reason], c);
    const orig = await rows("select * from transaction_payments where transaction_id=$1 order by id", [t.id], c);
    for (const p of orig)
      await insertPayment(c, { id: rev.id, branch_id: t.branch_id }, user, p.direction === "IN" ? "OUT" : "IN",
        p.currency, p.amount, p.method, "", `Reversal of ${t.reference}`);
    await audit(c, t.id, user, "reversed", { reason, reversalId: rev.id });
    await logActivity(user, "transaction.reverse", { txId, reason }, c, t.branch_id);
    await notify(c, t.request_id, t.branch_id, `Transaction ${t.reference} reversed`);
  });
}
