"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Menu() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const item = (href: string, label: string) =>
    <Link href={href} aria-current={path === href ? "page" : undefined} onClick={() => setOpen(false)}>{label}</Link>;
  return (<>
    <button type="button" className="burger" aria-expanded={open} aria-controls="main-menu" aria-label="Menu"
      onClick={() => setOpen(!open)}><span aria-hidden="true">{open ? "✕" : "☰"}</span></button>
    <nav id="main-menu" aria-label="Main" className={open ? "open" : undefined}>
      {item("/rates", "Exchange Rates")}{item("/buy", "Buy Money")}
      {item("/sell", "Sell Money")}{item("/stores", "Our Stores")}{item("/contact", "Contact Us")}
    </nav>
  </>);
}
