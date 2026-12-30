"use client";
import { useState } from "react";
import { flagClass } from "../lib/site";

export function RateCarousel({ items }: { items: { code: string; name: string; rate: string }[] }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / 6));
  const step = (d: number) => setPage((page + d + pages) % pages);
  return (
    <div className="carousel">
      <button onClick={() => step(-1)} aria-label="Previous currencies">‹</button>
      <ul>{items.slice(page * 6, page * 6 + 6).map((x) =>
        <li key={x.code}><span className={`${flagClass(x.code)} round`} />{x.name}<strong>{x.rate}</strong></li>)}</ul>
      <button onClick={() => step(1)} aria-label="Next currencies">›</button>
    </div>
  );
}
