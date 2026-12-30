"use client";
import { useState } from "react";
import Link from "next/link";
import type { Rate } from "../lib/public";
import { flagClass, SITE } from "../lib/site";
import { SearchSelect } from "./search-select";
import { foreignFor, gbpFor, grouped } from "../lib/pricing";

type Type = "BUY" | "SELL";

/** Buy and Sell above the Home page heading. The calculator beside it follows. */
function Tabs({ type, setType }: { type: Type; setType: (t: Type) => void }) {
  return (<div className="htabs">{(["BUY", "SELL"] as const).map((t) =>
    <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>{t === "BUY" ? "Buy" : "Sell"} Currency</button>)}</div>);
}

export function Widget({ rates, type, setType }: { rates: Rate[]; type: Type; setType: (t: Type) => void }) {
  const [code, setCode] = useState("EUR");
  // Whichever box was typed in last is kept; the other is calculated from it.
  const [entry, setEntry] = useState<{ box: "gbp" | "fx"; value: string }>({ box: "fx", value: "" });
  const r = rates.find((x) => x.code === code) ?? rates[0];
  if (!r) return null;
  const buying = type === "BUY", rate = buying ? r.buy : r.sell;
  const swap = () => setType(buying ? "SELL" : "BUY");
  const gbp = entry.box === "gbp" ? entry.value : gbpFor(entry.value, rate);
  const fx = entry.box === "fx" ? entry.value : foreignFor(entry.value, rate);

  const box = (which: "gbp" | "fx", label: string) => {
    const unit = which === "gbp" ? "GBP" : r.code, value = which === "gbp" ? gbp : fx;
    return (<label>{label} <b>{unit}</b><span className="field">
      <span className={which === "gbp" ? "fi fi-gb" : `fi fi-${flagClass(r.code).split("fi-")[1]}`} />
      <input inputMode="decimal" placeholder="0.00" autoComplete="off" aria-label={`${label}, ${unit}`}
        value={entry.box === which || !Number(value) ? value : grouped(value)}
        onChange={(e) => setEntry({ box: which, value: e.target.value.replace(/[,\s£]/g, "") })} /></span></label>);
  };

  return (
      <form className="widget" action="/request">
        <div className="whead"><h2 aria-live="polite">{buying ? "Buy" : "Sell"} Currency</h2>
          <button type="button" onClick={swap}>{buying ? "Sell" : "Buy"} instead</button></div>
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="amount" value={gbpFor(fx, rate) ? Number(fx).toFixed(2) : ""} />
        <div className="body">
          <SearchSelect label="Select Currency" name="currency" value={r.code} onChange={setCode} options={rates.map((x) => ({ value: x.code, label: x.name, hint: x.code }))} />
          <div className="pair">
            {buying ? box("gbp", "You pay") : box("fx", "You give us")}
            <button type="button" className="swap" onClick={swap}
              aria-label={`Switch to ${buying ? "selling" : "buying"}`} title={`Switch to ${buying ? "selling" : "buying"}`}><span aria-hidden="true">⇄</span></button>
            {buying ? box("fx", "You receive") : box("gbp", "We pay you")}
          </div>
          <div className="quote">Today&apos;s Best Exchange Rate<strong>1 GBP = {Number(rate).toFixed(6)} {r.code}</strong>
            {r.sample ? "Sample rate for demonstration" : "Online rate only - rates in branch will differ"}</div>
          <button className="go"><span>{buying ? "Buy" : "Sell"} currency</span><span aria-hidden="true">›</span></button>
        </div>
      </form>
  );
}

export function Hero({ rates }: { rates: Rate[] }) {
  const [type, setType] = useState<"BUY" | "SELL">("BUY");
  return (
    <div className="hero"><div className="wrap">
      <div>
        <Tabs type={type} setType={setType} />
        {type === "BUY"
          ? <h1>Spend your money on <span className="y">your holiday</span><br />not on your currency.</h1>
          : <h1>Back from <span className="y">your holiday?</span><br />Sell us your leftover currency.</h1>}
        <p className="lead">At Access Bureau we offer a fast and secure way to <Link href="/request?type=BUY">buy</Link> and <Link href="/request?type=SELL">sell</Link> travel
          money with over 40 currencies at competitive <Link href="/rates">exchange rates.</Link></p>
        <p>We pride ourselves on 0% Commission and no hidden charges what you see is what you get it couldn’t be simpler.</p>
        <div className="actions">
          <a href="#why">Find Out More</a>
          <a className="tp" href={SITE.trustpilot} target="_blank" rel="noreferrer"><b>★</b> Trustpilot</a>
        </div>
      </div>
      <Widget rates={rates} type={type} setType={setType} />

    </div></div>
  );
}

export function BuyHero({ rates }: { rates: Rate[] }) {
  const [type, setType] = useState<Type>("BUY");
  return (
    <div className="hero wave"><div className="wrap">
      <div>
        <div className="htabs"><span>Buy Currency</span></div>
        <h1>Buy Your <span className="y">Travel Money</span> Online</h1>
        <p className="intro">Ordering your travel money online ensures you get the best rates available, it’s quick and easy. Simply reserve online, then pay when you <Link href="/#stores">collect in store</Link></p>
        <div className="actions">
          <Link href="/request?type=BUY">Buy Travel Money</Link>
          <Link className="white" href="/sell">Sell Money</Link>
        </div>
      </div>
      <Widget rates={rates} type={type} setType={setType} />
    </div></div>
  );
}

export function SellHero({ rates }: { rates: Rate[] }) {
  const [type, setType] = useState<Type>("SELL");
  return (
    <div className="hero wave"><div className="wrap">
      <div>
        <div className="htabs"><span>Sell Currency</span></div>
        <h1>Sell Your <span className="y">Travel Money</span> Online</h1>
        <p className="intro">We offer the option for you to sell more than 40 different currencies to us. By using our convenient sell currency order form online, you can ensure that you receive our best rates.</p>
        <div className="actions">
          <Link href="/request?type=SELL">Sell Money</Link>
          <Link className="white" href="/buy">Buy Travel Money</Link>
        </div>
      </div>
      <Widget rates={rates} type={type} setType={setType} />
    </div></div>
  );
}

export function StoresHero({ rates, stores }: { rates: Rate[]; stores: { id: number; name: string }[] }) {
  const [type, setType] = useState<Type>("BUY");
  return (
    <div className="hero wave"><div className="wrap">
      <div>
        <div className="htabs"><span>Our Stores</span></div>
        <h1 className="storeh">We’re a <span className="y">leading provider</span> of travel money in London.</h1>
        <p className="intro strong">Our branches are conveniently located near London&apos;s busiest stations, Victoria and Liverpool Street, so it&apos;s easy to get the best deal on your currency exchange.</p>
        <div className="actions">{stores.map((s) => <Link key={s.id} href={`/stores/${s.id}`}>{s.name}</Link>)}</div>
      </div>
      <Widget rates={rates} type={type} setType={setType} />
    </div></div>
  );
}

export function RatesHero({ rates }: { rates: Rate[] }) {
  const [type, setType] = useState<Type>("BUY");
  return (
    <div className="hero wave"><div className="wrap">
      <div>
        <div className="htabs"><span>Exchange Rates</span></div>
        <h1>Today’s <span className="y">Exchange Rates</span></h1>
        <p className="intro">Check our latest online rates, work out your amount with the calculator, then order for your chosen branch.</p>
        <div className="actions">
          <Link href="/request?type=BUY">Buy Travel Money</Link>
          <Link className="white" href="/request?type=SELL">Sell Money</Link>
        </div>
      </div>
      <Widget rates={rates} type={type} setType={setType} />
    </div></div>
  );
}
