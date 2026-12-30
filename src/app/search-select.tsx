"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

/** `hint` is shown in grey beside the name and can be searched too, such as a currency code. */
export interface Option { value: string; label: string; hint?: string }
interface Props {
  label: string; options: Option[]; name?: string; required?: boolean; placeholder?: string;
  value?: string; onChange?: (value: string) => void; // when the parent keeps the value
  defaultValue?: string;                               // otherwise; the first option if there is no placeholder
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Options containing every word typed, those where a word starts with the text first. */
function search(options: Option[], query: string) {
  const q = plain(query).trim();
  if (!q) return options;
  const text = (o: Option) => ` ${plain(`${o.label} ${o.hint ?? ""}`)}`;
  const found = options.filter((o) => q.split(/\s+/).every((w) => text(o).includes(w)));
  return [...found.filter((o) => text(o).includes(` ${q}`)), ...found.filter((o) => !text(o).includes(` ${q}`))];
}

/** The site's dropdown: use it in place of <select>. The list opens with a search box at the top. */
export function SearchSelect({ label, options, name, required, placeholder, value, onChange, defaultValue }: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  // A choice is dropped when the page is refreshed with a new default.
  const [picked, setPicked] = useState<{ from?: string; value: string }>();

  const wanted = value ?? (picked && picked.from === defaultValue ? picked.value : defaultValue);
  const current = options.find((o) => o.value === wanted) ?? (placeholder === undefined ? options[0] : undefined);
  const found = search(options, query);

  function show(text = "") {
    setQuery(text); setAt(text ? 0 : Math.max(0, options.findIndex((o) => o === current))); setOpen(true);
  }
  function close() { setOpen(false); button.current?.focus({ preventScroll: true }); }
  function choose(o?: Option) {
    if (!o) return;
    setPicked({ from: defaultValue, value: o.value }); onChange?.(o.value); close();
  }

  // The list is fixed to the window so that scrolling cards do not cut it off.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = button.current!.getBoundingClientRect(), p = popup.current!;
      const below = innerHeight - b.bottom - 8, above = b.top - 8, up = below < 260 && above > below;
      Object.assign(p.style, { left: `${b.left}px`, width: `${b.width}px`, maxHeight: `${Math.min(340, up ? above : below)}px`,
        top: up ? "auto" : `${b.bottom + 2}px`, bottom: up ? `${innerHeight - b.top + 2}px` : "auto" });
    };
    const outside = (e: PointerEvent) => { if (!root.current!.contains(e.target as Node)) setOpen(false); };
    place();
    // On a touch screen the keyboard would cover the list, so it only opens when the search box is tapped.
    (matchMedia("(pointer: fine)").matches ? input : popup).current!.focus({ preventScroll: true });
    addEventListener("scroll", place, true); addEventListener("resize", place); document.addEventListener("pointerdown", outside);
    return () => { removeEventListener("scroll", place, true); removeEventListener("resize", place); document.removeEventListener("pointerdown", outside); };
  }, [open]);
  useEffect(() => { if (open) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: "nearest" }); }, [open, at, id]);

  function keys(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (found.length) setAt((at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
    } else if (e.key === "Enter") { e.preventDefault(); choose(found[at]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") close(); // focus then moves on from the button
  }

  return (
    <div className="ss" ref={root}>
      <label htmlFor={`${id}-button`}><span id={`${id}-label`}>{label}</span>
        <button type="button" className={current ? "ss-button" : "ss-button empty"} id={`${id}-button`} ref={button} aria-haspopup="listbox" aria-expanded={open}
          aria-labelledby={`${id}-label ${id}-value`} onClick={() => open ? close() : show()}
          onKeyDown={(e) => {
            if (open) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); show(); }
            else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); show(e.key); }
          }}><span id={`${id}-value`}>{current?.label ?? placeholder}</span></button></label>
      {/* Carries the value in the form, and lets the browser ask for it when it is required */}
      <input className="ss-value" name={name} required={required} value={current?.value ?? ""} onChange={() => {}} tabIndex={-1} aria-hidden="true"
        autoComplete="off" onFocus={() => button.current?.focus()} />
      {open && <div className="ss-popup" ref={popup} tabIndex={-1} onKeyDown={keys}>
        <input ref={input} type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-list`} aria-label={`Search: ${label}`}
          aria-activedescendant={found[at] ? `${id}-${at}` : undefined} placeholder="Search..." autoComplete="off" spellCheck={false}
          value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }} />
        <ul role="listbox" id={`${id}-list`} aria-labelledby={`${id}-label`}>{found.map((o, i) =>
          <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={o === current} className={i === at ? "at" : undefined}
            onMouseDown={(e) => e.preventDefault()} onMouseMove={() => i !== at && setAt(i)} onClick={() => choose(o)}>
            {o.label}{o.hint && <small>{o.hint}</small>}</li>)}</ul>
        {found.length === 0 && <p role="status">No results found</p>}
      </div>}
    </div>
  );
}
