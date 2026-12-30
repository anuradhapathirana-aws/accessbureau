"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Menu() {
  const path = usePathname();
  const item = (href: string, label: string) => <Link href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>;
  return (
    <nav aria-label="Main">
      {item("/rates", "Exchange Rates")}{item("/buy", "Buy Money")}
      {item("/sell", "Sell Money")}{item("/stores", "Our Stores")}{item("/contact", "Contact Us")}
    </nav>
  );
}
