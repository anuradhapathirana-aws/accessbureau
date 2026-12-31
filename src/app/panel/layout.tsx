import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "./panel.css";
import { requireUser } from "../../lib/web";
import { can } from "../../lib/auth";
import { one } from "../../lib/db";
import { PanelMenu, type MenuItem } from "./menu";

export const metadata = { title: "Staff | Access Bureau" };

export default async function Panel({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const x = await one(
    `select (select count(*)::int from system_notifications where user_id=$1 and read_at is null) unread,
       (select name from branches where id=$2) branch, (select name from branch_roles where key=$3) role`, [u.id, u.branch_id, u.role]);
  // Hiding a link is only for convenience: every page checks the permission itself.
  const daily: MenuItem[] = [{ href: "/panel", label: "Dashboard", icon: "dashboard" }];
  if (can(u, "request.view")) daily.push({ href: "/panel/requests", label: "Orders", icon: "orders" });
  daily.push({ href: "/panel/notifications", label: "Notifications", icon: "notifications", count: x.unread });
  const manage: MenuItem[] = [];
  if (can(u, "rates.manage")) manage.push({ href: "/panel/rates", label: "Rates", icon: "rates" });
  if (can(u, "branches.manage")) manage.push({ href: "/panel/branches", label: "Branches", icon: "branches" });
  if (can(u, "users.manage")) manage.push({ href: "/panel/staff", label: "Staff", icon: "staff" });
  if (can(u, "emails.manage")) manage.push({ href: "/panel/emails", label: "Emails", icon: "emails" });
  if (can(u, "audit.view")) manage.push({ href: "/panel/audit", label: "Audit log", icon: "audit" });
  return (
    <div className="staff">
      <PanelMenu groups={[{ items: daily }, { title: "Manage", items: manage }]} place={x.branch ?? "Head Office"} name={u.name} role={x.role} />
      <main>{children}</main>
    </div>
  );
}
