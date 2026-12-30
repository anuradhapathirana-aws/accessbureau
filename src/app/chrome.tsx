import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "flag-icons/css/flag-icons.min.css";
import "./site.css";
import Link from "next/link";
import { Menu } from "./menu";
import { SocialIcon } from "./icons";
import { SITE } from "../lib/site";

/* eslint-disable @next/next/no-img-element */
export function SiteFrame({ children }: { children: React.ReactNode }) {
  const social = Object.entries(SITE.social).filter(([, url]) => url);
  const legal = [["Cookie Policy", SITE.links.cookie], ["Privacy Policy", SITE.links.privacy], ["Terms & Conditions", SITE.links.terms]].filter(([, url]) => url);
  return (
    <div className="site" id="top">
      <header className="top"><div className="wrap">
        <Link href="/"><img src="/brand/logo.png" alt="Access Bureau" width={290} height={42} /></Link>
        <Menu />
      </div></header>
      {children}
      <footer className="foot" id="contact"><div className="wrap">
        <div className="cols">
          <div><img src="/brand/logo.png" alt="Access Bureau" />
            <p>{SITE.address.map((l) => <span key={l}>{l}<br /></span>)}</p>
            {SITE.companyNumber && <p><strong>Company Registration No:</strong><br />{SITE.companyNumber}</p>}</div>
          <div><h3>Travel Money</h3><Link href="/rates">Exchange Rates</Link><Link href="/buy">Buy Money</Link><Link href="/sell">Sell Money</Link></div>
          <div><h3>Quick links</h3><Link href="/stores">Our Stores</Link><Link href="/contact">Contact Us</Link></div>
          <div>{social.length > 0 && <><h3>Follow Us On</h3><div className="social">{social.map(([n, url]) =>
            <a key={n} href={url} target="_blank" rel="noreferrer" aria-label={n[0].toUpperCase() + n.slice(1)}><SocialIcon name={n} /></a>)}</div></>}</div>
        </div>
        <div className="legal">{legal.map(([n, url]) => <a key={n} href={url}>{n}</a>)}</div>
        <div>© Access Bureau {new Date().getFullYear()}. All Rights Reserved.</div>
      </div></footer>
      <div className="float">
        <a href="#top" aria-label="Back to top">︿</a>
        {SITE.whatsapp && <a className="wa" href={`https://wa.me/${SITE.whatsapp}`} aria-label="Chat on WhatsApp"><SocialIcon name="whatsapp" /></a>}
      </div>
    </div>
  );
}
