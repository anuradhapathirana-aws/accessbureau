import Link from "next/link";
import { rows } from "../../lib/db";
import { publicRates } from "../../lib/public";
import { SiteFrame } from "../chrome";
import { SellHero } from "../hero";
import { Reviews } from "../reviews";

/* eslint-disable @next/next/no-img-element */
export const metadata = { title: "Sell Currency | Access Bureau", description: "Sell your leftover travel money online or in branch in London. Over 40 currencies bought at 0% commission." };

export default async function Sell() {
  // Opening times come from the branch settings, so they are only ever edited in one place.
  const branches = await rows("select id,name,opening_hours from branches where active order by code");
  return (
    <SiteFrame>
      <SellHero rates={await publicRates()} />
      <section className="wrap"><div className="collect wide">
        <img src="/brand/sell.png" alt="" />
        <h2>Sell your travel currency online or in branch<br />with our best rates</h2>
        <p>We offer great travel currency <Link href="/rates">exchange rates</Link> on over 40 currencies at 0% commission. Order Euros, Dollars, Turkish Lira and more online today to get our enhanced web rates on Click &amp; Collect orders</p>
        <Link className="cta dark" href="/request?type=SELL">Sell Travel Currency</Link>
      </div></section>
      <Reviews />
      <section className="wrap"><div className="faqs">
        <h2 className="center">Sell Currency FAQs</h2>
        <details name="faq" open><summary>How to sell foreign currency with Access-Bureau?</summary>
          <p>To sell currency, simply place your order online and then exchange in-store.</p>
          <p>Placing an online order<br />1. <strong>Create your order</strong><br />By selecting the amount of currency you want to sell and your nearest collection<br />
            2. <strong>Enter your details</strong><br />Enter your name, email address, and phone number<br />
            3. <strong>Order confirmation</strong><br />Review your order. You’ll also receive an order confirmation email stating these details.</p>
        </details>
        <details name="faq"><summary>How do I complete my Sell Currency order?</summary>
          <p>Visit your chosen branch with your currency, your reference number and valid photo identification. The team will check your currency and confirm the rate, then pay you in pounds.</p>
        </details>
        <details name="faq"><summary>What are your store opening times?</summary>
          {branches.map((b) => <p key={b.id} style={{ whiteSpace: "pre-line" }}><strong>{b.name}</strong>{"\n"}{b.opening_hours.split("|").map((s: string) => s.trim()).join("\n")}</p>)}
        </details>
      </div></section>
    </SiteFrame>
  );
}
