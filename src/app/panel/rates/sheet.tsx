"use client";
import { useEffect, useState, useTransition } from "react";
import { customerRate } from "../../../lib/pricing";
import { saveRatesAction } from "../../actions";
import { Flag } from "../order-bits";

export interface RateRow { code: string; name: string; mid: string; buy: string; sell: string; visible: boolean; stale: boolean; source: string; updated: string }
type Edit = Partial<Pick<RateRow, "mid" | "buy" | "sell" | "visible">>;

const number = (s: string) => /^\d{1,9}(\.\d{0,8})?$/.test(s) && Number(s) > 0;
const percent = (s: string) => /^\d{1,2}(\.\d{0,3})?$/.test(s) && Number(s) < 50;
const needsCheck = (r: RateRow) => r.visible && (!r.mid || r.stale);
const FILTERS = [["all", "All"], ["shown", "On website"], ["hidden", "Hidden"], ["check", "Needs attention"]] as const;

function State({ r }: { r: RateRow }) {
  const [text, kind] = !r.mid ? ["No rate", "bad"] : r.stale ? ["Too old: not on sale", "bad"] : r.source === "Manual" ? ["Typed in", "hand"]
    : r.source.startsWith("DEMO") ? ["Demo rate", "demo"] : ["Automatic", "good"];
  return <><span className={`tag ${kind}`}>{text}</span>{r.updated && <small>{r.updated}</small>}</>;
}

/** All rates in one table. Only the fields that were changed are sent, so an automatic update meanwhile is never undone. */
export function RateSheet({ list }: { list: RateRow[] }) {
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [find, setFind] = useState("");
  const [show, setShow] = useState<typeof FILTERS[number][0]>("all");
  const [note, setNote] = useState<{ error?: string; ok?: string }>({});
  const [busy, start] = useTransition();
  const changed = Object.keys(edits);

  useEffect(() => {
    if (!changed.length) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [changed.length]);

  function set(r: RateRow, change: Edit) {
    setNote({});
    setEdits((all) => {
      const e: Edit = { ...all[r.code], ...change };
      for (const k of Object.keys(e) as (keyof Edit)[]) if (e[k] === r[k]) delete e[k];
      const { [r.code]: _, ...rest } = all;
      return Object.keys(e).length ? { ...rest, [r.code]: e } : rest;
    });
  }
  const rowNow = (r: RateRow) => ({ ...r, ...edits[r.code] });
  /** How far a typed rate is from the current one, in percent, when that is unusual. */
  const jump = (r: RateRow) => {
    const mid = edits[r.code]?.mid;
    if (!mid || !r.mid || !number(mid)) return 0;
    const p = Math.round((Number(mid) / Number(r.mid) - 1) * 100);
    return Math.abs(p) > 20 ? p : 0;
  };
  const jumps = list.filter((r) => jump(r) !== 0);

  function save() {
    if (jumps.length && !confirm(`These rates change by more than 20%:\n\n${jumps.map((r) => `${r.code}: ${r.mid} to ${edits[r.code].mid}`).join("\n")}\n\nAre they correct?`)) return;
    const sent = edits;
    start(async () => {
      const out = await saveRatesAction(Object.entries(sent).map(([currency, e]) => ({ currency, ...e })));
      setNote(out);
      if (!out.error) setEdits({});
    });
  }

  const words = find.trim().toLowerCase();
  const match = { all: () => true, shown: (r: RateRow) => r.visible, hidden: (r: RateRow) => !r.visible, check: needsCheck };
  const seen = list.filter((r) => match[show](r) && `${r.code} ${r.name}`.toLowerCase().includes(words));

  return (<>
    <div className="card sheet">
      <div className="rfind">
        <label>Find a currency<input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Euro or EUR" /></label>
        <div className="chips" role="group" aria-label="Show">{FILTERS.map(([key, label]) =>
          <button type="button" key={key} aria-pressed={show === key} onClick={() => setShow(key)}>{label} <b>{list.filter(match[key]).length}</b></button>)}</div>
      </div>
      {seen.length === 0 ? <p className="nothing">No currencies match.</p> : <div className="list" tabIndex={0} role="region" aria-label="Exchange rates"><table className="rates">
        <thead>
          <tr><th rowSpan={2}>Currency</th><th rowSpan={2}>Mid-market rate</th><th colSpan={2} className="g buys">Customer buys</th><th colSpan={2} className="g sells">Customer sells</th><th rowSpan={2}>Source</th><th rowSpan={2}>On website</th></tr>
          <tr><th className="buys">Our margin %</th><th className="buys num">Customer rate</th><th className="sells">Our margin %</th><th className="sells num">Customer rate</th></tr>
        </thead>
        <tbody>{seen.map((r) => {
          const x = rowNow(r), far = jump(r);
          const rate = (type: "BUY" | "SELL") => number(x.mid) && percent(x.buy) && percent(x.sell) ? Number(customerRate(x.mid, type, x.buy, x.sell)).toFixed(4) : "–";
          const field = (key: "mid" | "buy" | "sell", label: string, ok: boolean) => <input value={x[key]} inputMode="decimal" autoComplete="off" aria-label={`${r.code} ${label}`}
            aria-invalid={!ok} className={edits[r.code]?.[key] !== undefined ? "new" : undefined} onChange={(e) => set(r, { [key]: e.target.value.trim() })} />;
          return <tr key={r.code} className={edits[r.code] ? "edited" : undefined}>
            <td className="cur"><Flag code={r.code} /><span><strong>{r.code}</strong><small>{r.name}</small></span></td>
            <td className="mid" data-label="Mid-market rate">{field("mid", "mid-market rate", number(x.mid) || (!r.mid && !x.mid))}{far !== 0 && <small className="far" role="alert">{far > 0 ? "+" : ""}{far}%. Please check</small>}</td>
            <td className="buys m1" data-label="Buys: margin %">{field("sell", "margin when customers buy", percent(x.sell))}</td>
            <td className="buys num r1" data-label="Customer rate"><strong>{rate("BUY")}</strong></td>
            <td className="sells m2" data-label="Sells: margin %">{field("buy", "margin when customers sell", percent(x.buy))}</td>
            <td className="sells num r2" data-label="Customer rate"><strong>{rate("SELL")}</strong></td>
            <td className="src"><State r={r} /></td>
            <td className="web"><input type="checkbox" role="switch" checked={x.visible} aria-label={`Show ${r.code} on the website`} onChange={(e) => set(r, { visible: e.target.checked })} /></td>
          </tr>;
        })}</tbody>
      </table></div>}
    </div>
    {(changed.length > 0 || note.error || note.ok) && <div className="savebar">
      <p role="status" className={note.error ? "bad" : undefined}>{note.error ?? note.ok ?? <><strong>{changed.length}</strong> {changed.length === 1 ? "currency" : "currencies"} changed: {changed.slice(0, 8).join(", ")}{changed.length > 8 && "…"}</>}</p>
      {changed.length > 0 && <><button type="button" className="undo" disabled={busy} onClick={() => { setEdits({}); setNote({}); }}>Undo</button>
        <button type="button" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save changes"}</button></>}
    </div>}
  </>);
}
