"use client";
import { useState } from "react";
import Link from "next/link";
import type { Rate } from "../lib/public";
import { flagClass } from "../lib/site";

export function RateTable({ rates }: { rates: Rate[] }) {
  const [q, setQ] = useState("");
  const find = q.trim().toLowerCase();
  const shown = rates.filter((r) => !find || `${r.name} ${r.code}`.toLowerCase().includes(find));
  return (<>
    <label className="search">Search for a currency<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Euro, USD, Lira..." /></label>
    <div className="scroll"><table className="rates">
      <thead><tr><th>Currency</th><th>We sell</th><th>We buy</th><th>Order</th></tr></thead>
      <tbody>{shown.map((r) => <tr key={r.code}>
        <td><span className={`${flagClass(r.code)} round`} /><span>{r.name}<small>{r.code}</small></span></td>
        <td>{Number(r.buy).toFixed(4)}</td><td>{Number(r.sell).toFixed(4)}</td>
        <td><Link className="b" href={`/request?type=BUY&currency=${r.code}`}>Buy</Link><Link className="b s" href={`/request?type=SELL&currency=${r.code}`}>Sell</Link></td>
      </tr>)}</tbody>
    </table></div>
    {shown.length === 0 && <p role="status">No currency matches “{q}”. Please call a branch to ask about it.</p>}
  </>);
}
