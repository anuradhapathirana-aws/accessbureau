"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "../actions";

const ICONS = {
  dashboard: <path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z" />,
  requests: <path d="M9 3h6v4H9zM9 5H5v16h14V5h-4M9 12h6M9 16h6" />,
  notifications: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9M10 21h4" />,
  rates: <path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" />,
  branches: <path d="M4 10v11h16V10M2 10l2-7h16l2 7zM9 21v-6h6v6" />,
  staff: <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21c0-4 3-6 7-6s7 2 7 6M16 3.500a4 4 0 0 1 0 7M19 15.500c2 .8 3 2.700 3 5.500" />,
  emails: <path d="M3 5h18v14H3zM3 6l9 7 9-7" />,
  audit: <path d="M12 2 4 5v6c0 5 3.400 9 8 11 4.600-2 8-6 8-11V5zM9 12l2 2 4-4" />,
};
export interface MenuItem { href: string; label: string; icon: keyof typeof ICONS; count?: number }
interface Props { groups: { title?: string; items: MenuItem[] }[]; place: string; name: string; role: string }

/* eslint-disable @next/next/no-img-element */
export function PanelMenu({ groups, place, name, role }: Props) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const unread = groups.flatMap((g) => g.items).reduce((n, i) => n + (i.count ?? 0), 0);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [open]);
  const here = (href: string) => path === href || (href !== "/panel" && path.startsWith(`${href}/`));

  return (
    <aside className={open ? "side open" : "side"}>
      <div className="bar">
        <Link href="/panel" onClick={() => setOpen(false)}><img src="/brand/logo.png" alt="Access Bureau" width={290} height={42} /></Link>
        <button type="button" className="burger" aria-expanded={open} aria-controls="panel-menu" onClick={() => setOpen(!open)}
          aria-label={unread ? `Menu, ${unread} unread notifications` : "Menu"}>
          <span aria-hidden="true">{open ? "✕" : "☰"}</span>{unread > 0 && !open && <i aria-hidden="true" />}</button>
      </div>
      <div className="fold" id="panel-menu">
        <p className="place">{place}</p>
        <nav aria-label="Staff menu">
          {groups.filter((g) => g.items.length).map((g, i) => <div key={i}>
            {g.title && <h2>{g.title}</h2>}
            {g.items.map((x) => <Link key={x.href} href={x.href} aria-current={here(x.href) ? "page" : undefined} onClick={() => setOpen(false)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[x.icon]}</svg>
              {x.label}{!!x.count && <b aria-label={`${x.count} unread`}>{x.count > 99 ? "99+" : x.count}</b>}</Link>)}
          </div>)}
        </nav>
        <div className="me"><p><strong>{name}</strong>{role !== name && <small>{role}</small>}</p>
          <form action={logoutAction}><button>Sign out</button></form></div>
      </div>
    </aside>
  );
}
