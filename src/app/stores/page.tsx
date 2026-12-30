import Link from "next/link";
import { rows } from "../../lib/db";
import { publicRates } from "../../lib/public";
import { SiteFrame } from "../chrome";
import { StoresHero } from "../hero";
import { Reviews } from "../reviews";
import { StoreDetails, storeColumns, type Store } from "../store-card";
import { StorePhoto } from "../store-photo";

export const metadata = { title: "Our Stores | Access Bureau", description: "Addresses, telephone numbers and opening times for the Access Bureau currency exchange branches in London." };

export default async function Stores() {
  const branches = await rows<Store>(`select ${storeColumns} from branches where active order by code`);
  return (
    <SiteFrame>
      <StoresHero rates={await publicRates()} stores={[...branches].reverse().map((b) => ({ id: b.id, name: b.name }))} />
      <section className="wrap">
        <div className="storeintro">
          <h2>We are dedicated to providing our customers<br />with great rates and excellent customer service.</h2>
          <p>Please contact our stores directly with any questions about your new<br />or existing store orders.</p>
        </div>
        <div className="stores">{branches.map((b) => <div className="store" key={b.id}>
          <StorePhoto b={b} />
          <StoreDetails b={b} />
          <Link className="visit" href={`/stores/${b.id}`}>Visit Branch Page</Link>
        </div>)}</div>
      </section>
      <Reviews />
    </SiteFrame>
  );
}
