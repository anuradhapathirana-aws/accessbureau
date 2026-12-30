import Link from "next/link";
import { publicRates } from "../../lib/public";
import { SiteFrame } from "../chrome";
import { BuyHero } from "../hero";
import { Reviews } from "../reviews";

/* eslint-disable @next/next/no-img-element */
export const metadata = { title: "Buy Currency | Access Bureau", description: "Order travel money online at our best rates and pay when you collect from our London branches. 0% commission." };

export default async function Buy() {
  return (
    <SiteFrame>
      <BuyHero rates={await publicRates()} />
      <section className="wrap"><div className="collect wide">
        <img src="/brand/collection.png" alt="" />
        <h2>Order travel currency online at our best rates<br />and pay on collection</h2>
        <p>We offer great travel currency <Link href="/rates">exchange rates</Link> on over 40 currencies at 0% commission. Order Euros, Dollars, Turkish Lira and more online today to get our enhanced web rates on Click &amp; Collect orders</p>
        <Link className="cta dark" href="/request?type=BUY">Buy Travel Currency</Link>
      </div></section>
      <Reviews />
      <section className="wrap"><div className="faqs">
        <h2 className="center">Buy Currency FAQs</h2>
        <details name="faq" open><summary>How to buy travel money with Access-Bureau</summary>
          <p>To buy currency, simply place your order online in 3 simple steps:</p>
          <p>1. Create your order<br />Select the amount of currency you need and your nearest collection point.<br />
            2. Enter your details<br />Enter your name, email address, and phone number.<br />
            3. Order confirmation<br />Review your order. You’ll also receive an order confirmation email stating these details.</p>
          <p>We’ll send you an order confirmation email immediately. Then you’ll be notified when your order is ready for collection. Once your order is ready for collection, it will be held in-store at your pre-secured rate for two days.</p>
        </details>
        <details name="faq"><summary>How can I pay for my travel money order in store?</summary>
          <p>You can pay when you collect, by cash, card or bank transfer. Please contact your branch if you have a question about a payment method.</p>
        </details>
        <details name="faq"><summary>What do I need to bring to pick up my travel money?</summary>
          <p>Bring your reference number, valid photo identification such as a passport or driving licence, and your payment.</p>
        </details>
      </div></section>
    </SiteFrame>
  );
}
