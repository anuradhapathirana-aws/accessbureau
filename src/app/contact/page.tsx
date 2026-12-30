import Link from "next/link";
import { rows } from "../../lib/db";
import { parseHours } from "../../lib/hours";
import type { Search } from "../../lib/web";
import { contactAction } from "../actions";
import { BranchMap } from "../branch-map";
import { SiteFrame } from "../chrome";
import { LineIcon } from "../icons";
import { SearchSelect } from "../search-select";
import { storeColumns, type Store } from "../store-card";
import { Messages } from "../ui";

export const metadata = { title: "Contact Us | Access Bureau", description: "Call or message your nearest Access Bureau currency exchange branch in London." };

const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** One line per day, Monday first, or the text as staff wrote it if it cannot be read. */
function days(text: string) {
  const h = parseHours(text);
  return h ? [1, 2, 3, 4, 5, 6, 0].map((d) => `${WEEK[d]} - ${h[d] ? h[d].join(" - ") : "Closed"}`) : text.split("|").map((x) => x.trim());
}

export default async function Contact({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const branches = await rows<Store & { latitude: string | null; longitude: string | null }>(
    `select ${storeColumns}, latitude, longitude from branches where active order by code`);
  const pins = branches.filter((b) => b.latitude !== null).map((b) => ({ id: b.id, name: b.name, lat: Number(b.latitude), lon: Number(b.longitude) }));
  return (
    <SiteFrame>
      {pins.length > 0 && <BranchMap pins={pins} />}
      <section className="wrap contact">
        <div className="intro">
          <h1>We are dedicated to providing our customers with great rates and excellent customer service.</h1>
          <p>Please contact our stores directly with any questions about your new or existing store orders.</p>
        </div>
        <div className="cards">{branches.map((b) => <article className="box" key={b.id}>
          <h2>Access Bureau {b.name}</h2>
          <div className="line"><LineIcon name="phone" /><a href={`tel:${b.phone.replace(/\s/g, "")}`}>{b.phone}</a></div>
          <div className="line"><LineIcon name="pin" /><address>Access Bureau,<br />{b.address.replace(/,\s*/, ",\n")}</address></div>
          <div className="line"><LineIcon name="clock" /><ul>{days(b.opening_hours).map((d) => <li key={d}>{d}</li>)}</ul></div>
          <div className="bs"><Link className="b" href={`/request?type=BUY&branch=${b.id}`}>Buy</Link><Link className="b s" href={`/request?type=SELL&branch=${b.id}`}>Sell</Link></div>
        </article>)}</div>
        <div className="box message" id="message">
          <h2>Contact Us</h2>
          <Messages q={q} />
          <form action={contactAction}>
            <label>Full Name<input name="name" placeholder="Full Name" required minLength={2} maxLength={100} autoComplete="name" /></label>
            <div className="pair">
              <label>Phone No<input type="tel" name="phone" placeholder="Phone No" pattern="[+0-9][0-9 \(\)\-]{6,24}" title="A telephone number" autoComplete="tel" /></label>
              <label>Email<input type="email" name="email" placeholder="Email" required maxLength={200} autoComplete="email" /></label>
            </div>
            <SearchSelect label="Branch" name="branchId" required placeholder="Select a Branch" options={branches.map((b) => ({ value: String(b.id), label: b.name }))} />
            <label>Message<textarea name="message" placeholder="Message" required minLength={5} maxLength={2000} rows={4} /></label>
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999 }} />
            <button>Submit</button>
          </form>
        </div>
      </section>
    </SiteFrame>
  );
}
