import Link from "next/link";
import { rows } from "../lib/db";
import { publicRates } from "../lib/public";
import { flagClass } from "../lib/site";
import { Reviews } from "./reviews";
import { StoreDetails, storeColumns, mapUrl, type Store } from "./store-card";
import { SiteFrame } from "./chrome";
import { Hero } from "./hero";
import { RateCarousel } from "./carousel";

/* eslint-disable @next/next/no-img-element */
const WHY = [
  ["Established For 25 years", "We have a wealth of experience and knowledge in the field of foreign exchange. With many connections in the local community, which can be helpful for customers who need assistance with their transactions."],
  ["Family Run Business", "Access Bureau is a family-run business and we are committed to providing personal and attentive service to our customers. We understand that each customer has different needs and we are always willing to go the extra mile."],
  ["Fast and easy service", "We understand that you don't want to spend hours waiting in line to exchange your currency. That's why we offer a fast and easy service, with no hidden fees or commissions."],
  ["Secure transactions", "We take security seriously and all of our transactions are protected by the latest security measures. You can be confident that your money is safe when you exchange it with Access Bureau."],
  ["Friendly and knowledgeable staff", "Our staff are always happy to help you with any questions you have. They can also give you advice on the best time to exchange your currency and which currencies are the most popular for your destination."],
  ["Wide range of currencies", "Access Bureau offers a wide range of currencies, so you can be sure to find the one you need for your trip. We also offer a variety of payment methods, so you can choose the one that's best for you."],
];
const FEATURED: Record<string, string> = { EUR: "Euros", USD: "US Dollar" };

export default async function Home() {
  const rates = await publicRates();
  const branches = await rows<Store>(`select ${storeColumns} from branches where active order by code`);
  const band = (lead: string, mid: string, tail: string, end: string, type: string, button: string) => (
    <div className="band"><div className="wrap">
      <span>{lead} <span className="y">{mid}</span> {tail} <span className="y">{end}</span></span>
      <Link href={`/request?type=${type}`}>{button}</Link>
    </div></div>);
  return (
    <SiteFrame>
      <Hero rates={rates} />

      <section className="wrap center">
        <h2 className="title">Order online and get the best exchange rates</h2>
        <div className="ratebox">
          <div style={{ textAlign: "left" }}>{rates.filter((r) => FEATURED[r.code]).map((r) =>
            <div className="feature" key={r.code}><span className={`${flagClass(r.code)} round`} /><span>{FEATURED[r.code]}<br />{Number(r.buy).toFixed(4)}</span></div>)}</div>
          <RateCarousel items={rates.map((r) => ({ code: r.code, name: r.name, rate: Number(r.buy).toFixed(4) }))} />
        </div>
        <Link className="cta" href="/rates">View All Exchange Rates</Link>
        {rates.some((r) => r.sample) && <p><small>Sample rates for demonstration only.</small></p>}
      </section>

      {band("Buy your currency,", "order online", "for the", "best rates", "BUY", "Buy Currency Now")}

      <section className="wrap"><div className="collect">
        <img src="/brand/collection.png" alt="" />
        <h2>Order your travel money<br />for collection</h2>
        <p>Secure our best currency conversion rates online and pick up your foreign cash at one of our branches quickly and easily.</p>
        <Link className="cta" href="/request?type=BUY">Travel Money Collection</Link>
      </div></section>

      <section className="grey" id="why"><div className="wrap center">
        <h2 className="title">Why Choose Us?</h2>
        <p><strong>We offer fast, secure currency exchange with over 40 currencies and competitive rates.</strong></p>
        <p>With 0% commission and no hidden charges, it&apos;s easy to get the best deal. Our branches are<br />conveniently located near London&apos;s busiest stations for easy pickup.</p>
        <div className="why">{WHY.map(([h, t], i) =>
          <article key={h}><img src={`/brand/why${i + 1}.png`} alt="" /><h3>{h}</h3><p>{t}</p></article>)}</div>
      </div></section>

      {band("Sell your currency,", "order online", "for the", "best buy back rates", "SELL", "Sell Currency Now")}

      <section className="wrap" id="stores">
        <h2 className="center">Visit one of our branches</h2>
        <div className="stores">{branches.map((b) => <div className="store" key={b.id}>
          <iframe title={`Map of ${b.name}`} loading="lazy" src={mapUrl(b.address)} />
          <StoreDetails b={b} />
          <Link className="b v" style={{ textAlign: "center", padding: 10, fontWeight: 700, textDecoration: "none" }} href={`/request?branch=${b.id}`}>Request at this branch</Link>
        </div>)}</div>
      </section>

      <Reviews />
    </SiteFrame>
  );
}
