import { one, rows } from "../../lib/db";
import { parseHours } from "../../lib/hours";
import { publicRates } from "../../lib/public";
import { orderSettings } from "../../lib/settings";
import { MAX_LINES } from "../../lib/requests";
import type { Search } from "../../lib/web";
import { SiteFrame } from "../chrome";
import { OrderForm } from "./form";

export const metadata = { title: "Order Currency | Access Bureau", description: "Order travel money online, see the exact total and choose a branch and time to visit." };

export default async function RequestPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const branches = await rows("select id,name,opening_hours from branches where active order by code");
  const uk = await one("select to_char(now(),'YYYY-MM-DD HH24:MI') now, to_char(now() + interval '89 days','YYYY-MM-DD') max");
  return (<SiteFrame>
    <section className="wrap">
      {/* The key starts a fresh order when switching between Buy and Sell */}
      <OrderForm key={`${q.type}`} type={q.type === "SELL" ? "SELL" : "BUY"} rates={await publicRates()} settings={await orderSettings()} maxLines={MAX_LINES} now={uk.now} maxDate={uk.max}
        branches={branches.map((b) => ({ id: b.id, name: b.name, hours: parseHours(b.opening_hours) }))}
        start={{ currency: q.currency, amount: q.amount, branch: q.branch }} />
    </section>
  </SiteFrame>);
}
