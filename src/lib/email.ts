import nodemailer from "nodemailer";
import { pool, rows, one, tx, Db } from "./db";

export const TEMPLATES: Record<string, { subject: string; body: string }> = {
  website_enquiry: {
    subject: "Website enquiry from {{name}}",
    body: `A message was sent to {{branch}} from the website.

Name: {{name}}
Email: {{email}}
Telephone: {{phone}}

{{message}}`,
  },
  request_received: {
    subject: "Your Access Bureau Currency Exchange Request Received",
    body: `Dear {{name}},

We have received your request.

Request reference: {{reference}}
Transaction type: {{type}}
Currency: {{currency}}
Amount: {{amount}}
Selected branch: {{branch}}
Preferred visit: {{visit}}
Status: {{status}}

Rate: {{rate}}
Total: {{total}}
Track your order: {{link}}

Next steps: our branch team will review your request and email you.

Please note: submitting a request does NOT mean the transaction is confirmed or completed. {{rate_note}}

Kind regards,
Access Bureau Team`,
  },
  request_accepted: {
    subject: "Your Access Bureau Request Has Been Accepted",
    body: `Dear {{name}},

Your request has been accepted.

Request reference: {{reference}}
Currency: {{currency}}
Amount: {{amount}}
Branch: {{branch}}
Address: {{address}}
Telephone: {{phone}}
Confirmed visit: {{visit}}

When you visit, please bring this reference and valid photo identification.

Please confirm your visit: {{link}}

Kind regards,
Access Bureau Team`,
  },
  order_ready: {
    subject: "Your currency is ready to collect: {{reference}}",
    body: `Dear {{name}},

Your {{amount}} is ready to collect.

Branch: {{branch}}
Address: {{address}}
Telephone: {{phone}}
Visit: {{visit}}
Total to pay: {{total}}

Please bring your reference, valid photo identification and your payment.

{{rate_note}}

Track your order: {{link}}

Kind regards,
Access Bureau Team`,
  },
  request_rejected: {
    subject: "About your Access Bureau request {{reference}}",
    body: `Dear {{name}},

We are sorry, but we are unable to accept request {{reference}}.

Reason: {{message}}

Please contact {{branch}} on {{phone}} if you would like to discuss this.

Kind regards,
Access Bureau Team`,
  },
  info_required: {
    subject: "We need more information: {{reference}}",
    body: `Dear {{name}},

Before we can continue with request {{reference}}, we need the following:

{{message}}

Please reply to this email or call {{phone}}.

Kind regards,
Access Bureau Team`,
  },
  rescheduled: {
    subject: "New visit details: {{reference}}",
    body: `Dear {{name}},

The visit for request {{reference}} is now: {{visit}}
Branch: {{branch}}, {{address}}
{{message}}

Confirm or check your request: {{link}}

Kind regards,
Access Bureau Team`,
  },
  visit_confirmed: {
    subject: "Visit confirmed: {{reference}}",
    body: `Dear {{name}},

Your visit is confirmed for {{visit}} at {{branch}}, {{address}}.

Kind regards,
Access Bureau Team`,
  },
  contact_customer: {
    subject: "A message about your request {{reference}}",
    body: `Dear {{name}},

{{message}}

{{branch}} - {{phone}}

Kind regards,
Access Bureau Team`,
  },
  transaction_started: {
    subject: "Transaction update: {{reference}}",
    body: `Dear {{name}},

We have started processing your currency exchange (request {{reference}}) at {{branch}}.

Kind regards,
Access Bureau Team`,
  },
  payment_instructions: {
    subject: "Payment instructions: {{reference}}",
    body: `Dear {{name}},

Payment is pending for request {{reference}}.

Amount due: £{{gbp}}
{{message}}

Kind regards,
Access Bureau Team`,
  },
  thank_you: {
    subject: "Thank You for Choosing Access Bureau!",
    body: `Dear {{name}},

Thank you for visiting Access Bureau and completing your currency exchange transaction with us.

We appreciate your trust in our service.

Your transaction has been successfully completed.

Transaction Reference: {{transaction}}

Branch: {{branch}}

Transaction Date: {{date}}

If you need any further assistance with your currency exchange requirements, please feel free to contact us.

We look forward to serving you again.

Kind regards,

Access Bureau Team`,
  },
  cancelled: {
    subject: "Cancellation confirmation: {{reference}}",
    body: `Dear {{name}},

Request {{reference}} has been cancelled.

{{message}}

Kind regards,
Access Bureau Team`,
  },
};

const render = (s: string, v: Record<string, string>) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? "");

/** Queue inside the caller's database transaction. Nothing is sent here, so a mail outage never blocks a request. */
export async function queueEmail(
  db: Db, key: string, requestId: number | null, to: string, vars: Record<string, string>, dedupeKey?: string,
) {
  const t = await one("select * from email_templates where key=$1", [key], db);
  if (!t?.enabled) return;
  await db.query(
    `insert into email_notifications(template_key, request_id, to_email, subject, body, dedupe_key)
     values ($1,$2,$3,$4,$5,$6) on conflict (dedupe_key) do nothing`,
    [key, requestId, to, render(t.subject, vars).replace(/[\r\n]+/g, " "), render(t.body, vars), dedupeKey ?? null]);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const html = (body: string) =>
  `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
<div style="background:#10004f;color:#fff;padding:16px 24px;font-size:20px;font-weight:bold">Access Bureau</div>
<div style="padding:24px;border:1px solid #dde3ea;white-space:pre-wrap;line-height:1.5">${esc(body)}</div></div>`;

export type Transport = (m: { to: string; subject: string; text: string; html: string }) => Promise<"SENT" | "LOGGED">;

export async function defaultTransport(): Promise<Transport> {
  const env = process.env;
  if (!env.SMTP_HOST) {
    if (env.NODE_ENV === "production") throw new Error("SMTP_HOST must be set in production");
    return async (m) => { console.log(`[email not sent, no SMTP] ${m.to}: ${m.subject}`); return "LOGGED"; };
  }
  const t = nodemailer.createTransport({
    host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === "true",
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 10_000, socketTimeout: 20_000,
  });
  const setting = async (k: string) => (await one("select value from settings where key=$1", [k]))?.value as string;
  return async (m) => {
    await t.sendMail({ ...m, from: { name: await setting("sender_name"), address: await setting("sender_email") } });
    return "SENT";
  };
}

const MAX_ATTEMPTS = 5;

/** Sends due emails. Safe to run from several workers at once. */
export async function processEmailQueue(send: Transport, limit = 20): Promise<number> {
  const jobs = await rows(
    `update email_notifications set status='SENDING', next_attempt_at = now() + interval '5 minutes'
     where id in (select id from email_notifications
       where status in ('QUEUED','SENDING') and next_attempt_at <= now()
       order by id limit $1 for update skip locked)
     returning *`, [limit]);
  for (const j of jobs) {
    try {
      const status = await send({ to: j.to_email, subject: j.subject, text: j.body, html: html(j.body) });
      await tx(async (c) => {
        await c.query("update email_notifications set status=$2, attempts=attempts+1, sent_at=now(), last_error=null where id=$1", [j.id, status]);
        await c.query("insert into email_delivery_logs(email_id, ok, detail) values ($1,true,$2)", [j.id, status]);
      });
    } catch (e) {
      const attempts = j.attempts + 1;
      const failed = attempts >= MAX_ATTEMPTS;
      const msg = String((e as Error).message).slice(0, 500);
      await tx(async (c) => {
        await c.query(
          `update email_notifications set status=$2, attempts=$3, last_error=$4,
             next_attempt_at = now() + make_interval(mins => $5) where id=$1`,
          [j.id, failed ? "FAILED" : "QUEUED", attempts, msg, attempts * attempts]);
        await c.query("insert into email_delivery_logs(email_id, ok, detail) values ($1,false,$2)", [j.id, msg]);
        if (failed) await c.query(
          `insert into system_notifications(user_id, request_id, title)
           select id, $1, $2 from branch_users where role='SUPER_ADMIN' and active`,
          [j.request_id, `Email delivery failed: ${j.subject}`]);
      });
    }
  }
  return jobs.length;
}

export async function retryEmail(id: number) {
  await pool().query(
    "update email_notifications set status='QUEUED', attempts=0, next_attempt_at=now() where id=$1 and status='FAILED'", [id]);
}
