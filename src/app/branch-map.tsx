"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

export interface Pin { id: number; name: string; lat: number; lon: number }

// Map images. OpenStreetMap's free server suits light use; the live site uses a paid Mapbox key.
const TILE = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const SIZE = 256, MIN = 9, MAX = 17;
type Tile = [zoom: number, x: number, y: number];
/** Position on a world map that is 1 wide and 1 high (Web Mercator). */
const project = (p: { lat: number; lon: number }) =>
  ({ x: (p.lon + 180) / 360, y: (1 - Math.asinh(Math.tan(p.lat * Math.PI / 180)) / Math.PI) / 2 });

/** The branches on one street map that can be dragged, and zoomed with the buttons or the mouse wheel. */
export function BranchMap({ pins }: { pins: Pin[] }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 }); // map images load once the size is known
  const [{ x: cx, y: cy, zoom }, setAt] = useState(() => {
    const all = pins.map(project), mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
    return { x: mid(all.map((p) => p.x)), y: mid(all.map((p) => p.y)), zoom: 12 };
  });
  // The images shown before the last zoom stay underneath, stretched, until the new ones have loaded.
  const [old, setOld] = useState<Tile[]>([]);
  // The hint beside the mouse pointer, until the visitor has zoomed or moved the map once.
  const tip = useRef<HTMLSpanElement>(null);
  const [used, setUsed] = useState(false);
  function hint(e: React.PointerEvent) {
    const t = tip.current; if (!t) return;
    const b = box.current!.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    const show = e.pointerType === "mouse" && !(e.target as Element).closest("a,button");
    t.style.opacity = show ? "1" : "0";
    if (show) t.style.transform = `translate(${x + 18 + t.offsetWidth > view.w ? x - t.offsetWidth - 10 : x + 18}px, ${y + 22 + t.offsetHeight > view.h ? y - t.offsetHeight - 8 : y + 22}px)`;
  }

  const world = SIZE * 2 ** zoom, left = Math.round(cx * world - view.w / 2), top = Math.round(cy * world - view.h / 2);
  const tiles: Tile[] = [];
  if (view.w) for (let x = Math.floor(left / SIZE); x * SIZE < left + view.w; x++)
    for (let y = Math.floor(top / SIZE); y * SIZE < top + view.h; y++) tiles.push([zoom, x, y]);

  /** Zooms one level, keeping the place at (px, py), measured from the middle of the map, where it is. */
  function zoomBy(step: 1 | -1, px = 0, py = 0) {
    const next = zoom + step;
    if (next < MIN || next > MAX) return false;
    const move = 1 / world - 1 / (SIZE * 2 ** next);
    setUsed(true); setOld(tiles); setAt({ x: cx + px * move, y: cy + py * move, zoom: next });
    return true;
  }

  // Mouse wheel. Added by hand because React's own wheel handler cannot stop the page from scrolling.
  const wheel = useRef<(e: WheelEvent) => void>(null);
  const turned = useRef({ by: 0, at: 0 });
  useEffect(() => {
    wheel.current = (e) => {
      const by = e.deltaY * (e.deltaMode ? 33 : 1) * (e.ctrlKey ? 10 : 1), step = by < 0 ? 1 : -1, t = turned.current;
      if (!by || (step > 0 ? zoom >= MAX : zoom <= MIN)) return; // fully zoomed: let the page scroll
      e.preventDefault();
      if (e.timeStamp - t.at < 120) return;                      // one level at a time, also on a touchpad
      t.by = Math.sign(t.by) === Math.sign(by) ? t.by + by : by;
      if (Math.abs(t.by) < 50) return;
      const b = box.current!.getBoundingClientRect();
      if (zoomBy(step, e.clientX - b.left - view.w / 2, e.clientY - b.top - view.h / 2)) turned.current = { by: 0, at: e.timeStamp };
    };
  });
  useEffect(() => {
    const el = box.current!, on = (e: WheelEvent) => wheel.current?.(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);
  useEffect(() => {
    const seen = new ResizeObserver(() => box.current && setView({ w: box.current.clientWidth, h: box.current.clientHeight }));
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);

  const image = ([z, x, y]: Tile) => { const size = SIZE * 2 ** (zoom - z); // eslint-disable-next-line @next/next/no-img-element
    return <img key={`${z}/${x}/${y}`} src={TILE(z, x, y)} alt="" draggable={false} style={{ left: x * size - left, top: y * size - top, width: size, height: size }} />; };

  return (
    <div className="map" ref={box} role="group" aria-label="Map of our branches"
      onPointerDown={(e) => { if ((e.target as Element).closest("a,button")) return; drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        const from = drag.current; if (!from) return hint(e);
        setUsed(true);
        const dx = e.clientX - from.x, dy = e.clientY - from.y; drag.current = { x: e.clientX, y: e.clientY };
        setAt((c) => ({ ...c, x: c.x - dx / world, y: c.y - dy / world }));
      }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      onPointerLeave={() => { if (tip.current) tip.current.style.opacity = "0"; }}>
      <div className="tiles">{old.filter((t) => t[0] !== zoom).map(image)}{tiles.map(image)}</div>
      {view.w > 0 && pins.map((p) => { const at = project(p); return (
        <Link key={p.id} className="pin" href={`/stores/${p.id}`} title={`Access Bureau ${p.name}`} aria-label={`Access Bureau ${p.name}`}
          style={{ left: at.x * world - left, top: at.y * world - top }}>
          <svg viewBox="0 0 24 36" width="32" height="48" aria-hidden="true"><path d="M12 1C5.900 1 1 5.900 1 12c0 8 11 23 11 23s11-15 11-23C23 5.900 18.100 1 12 1z" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="1.500" /><circle cx="12" cy="12" r="4.500" fill="var(--ink)" /></svg></Link>); })}
      <div className="zoom"><button type="button" aria-label="Zoom in" disabled={zoom >= MAX} onClick={() => zoomBy(1)}>+</button>
        <button type="button" aria-label="Zoom out" disabled={zoom <= MIN} onClick={() => zoomBy(-1)}>−</button></div>
      {!used && <span className="tip" ref={tip} aria-hidden="true">Scroll to zoom, drag to move</span>}
      <small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors</small>
    </div>
  );
}
