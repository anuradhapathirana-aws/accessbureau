import { one, tx } from "./db";
import { fail } from "./errors";
import { queueEmail } from "./email";
import { hit } from "./limits";

export interface Enquiry { branchId: number; name: string; email: string; phone: string; message: string; ip: string }

/** Queues a website enquiry to the chosen branch. Nothing is ever sent to the address the visitor typed. */
export function sendEnquiry(e: Enquiry) {
  const name = e.name.trim(), email = e.email.trim().toLowerCase(), phone = e.phone.trim(), message = e.message.trim();
  if (name.length < 2 || name.length > 100) fail("Enter your name");
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) || email.length > 200) fail("Enter a valid email address");
  if (phone && !/^[+\d][\d ()-]{6,24}$/.test(phone)) fail("Enter a valid telephone number");
  if (message.length < 5 || message.length > 2000) fail("Write a message of up to 2000 characters");
  return tx(async (c) => {
    if (!(await hit("contactIp", e.ip, c))) fail("Too many messages just now. Please call the branch");
    const b = (await one("select name,email from branches where id=$1 and active", [e.branchId], c)) ?? fail("Choose a branch");
    const recent = await one(
      `select count(*)::int total, count(*) filter (where position($1 in body) > 0)::int mine
       from email_notifications where template_key='website_enquiry' and created_at > now() - interval '1 hour'`,
      [`Email: ${email}\n`], c);
    if (recent.mine >= 3 || recent.total >= 60) fail("Too many messages just now. Please call the branch");
    const t = await one("select enabled from email_templates where key='website_enquiry'", [], c);
    if (!t?.enabled) fail("Messages are not available right now. Please call the branch");
    await queueEmail(c, "website_enquiry", null, b.email, { name, email, phone: phone || "not given", branch: b.name, message });
  });
}
