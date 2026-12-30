import { publicRates } from "../../lib/public";
import { SiteFrame } from "../chrome";
import { RatesHero } from "../hero";
import { RateTable } from "../rate-table";
import { Reviews } from "../reviews";
import { when } from "../ui";

export const metadata = { title: "Exchange Rates | Access Bureau", description: "Today's online exchange rates for buying and selling travel money with Access Bureau." };

export default async function Rates() {
  const rates = await publicRates();
  const oldest = rates.length ? new Date(Math.min(...rates.map((r) => r.updated.getTime()))) : null;
  return (
    <SiteFrame>
      <RatesHero rates={rates} />
      <section className="wrap ratepage">
        <h2 className="title">Today&apos;s exchange rates</h2>
        <p className="center">Rates are shown per £1. “We sell” is when you buy currency from us; “We buy” is when you sell it to us.</p>
        <RateTable rates={rates} />
        <p><small>{rates.some((r) => r.sample) && "Sample rates for demonstration only. "}{oldest && `Last updated ${when(oldest)}. `}Online rates only, rates in branch may differ.</small></p>
      </section>
      <Reviews />
    </SiteFrame>
  );
}
