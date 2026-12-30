import { rows } from "../../lib/db";
import type { Search } from "../../lib/web";
import { contactAction } from "../actions";
import { SiteFrame } from "../chrome";
import { StoreDetails, storeColumns, type Store } from "../store-card";
import { StorePhoto } from "../store-photo";
import { Messages } from "../ui";

export const metadata = { title: "Contact Us | Access Bureau", description: "Call or message your nearest Access Bureau currency exchange branch in London." };

export default async function Contact({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const branches = await rows<Store>(`select ${storeColumns} from branches where active order by code`);
  return (
    <SiteFrame>
      <div className="branchhead"><div className="wrap">
        <div className="htabs"><span>Contact Us</span></div>
        <h1>We’re here to <span className="y">help you</span></h1>
        <p>Call your nearest branch, or send us a message below.</p>
      </div></div>
      <section className="wrap">
        <div className="stores">{branches.map((b) => <div className="store" key={b.id}><StorePhoto b={b} /><StoreDetails b={b} /></div>)}</div>
      </section>
      <section className="grey" id="message"><div className="wrap enquiry">
        <h2 className="center">Send us a message</h2>
        <Messages q={q} />
        <form action={contactAction}>
          <label>Branch<select name="branchId" required>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <div className="row">
            <label>Name<input name="name" required maxLength={100} autoComplete="name" /></label>
            <label>Email<input type="email" name="email" required autoComplete="email" /></label>
          </div>
          <label>Telephone (optional)<input type="tel" name="phone" autoComplete="tel" /></label>
          <label>Message<textarea name="message" required minLength={5} maxLength={2000} rows={5} /></label>
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999 }} />
          <button>Send message</button>
        </form>
      </div></section>
    </SiteFrame>
  );
}
