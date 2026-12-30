export type Hours = ([open: string, close: string] | null)[]; // Sunday first, null = closed

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Reads "Mon - Fri: 08:00 - 19:00 | Saturday: 09:30 - 17:00 | Sunday: closed". Null if it is written another way. */
export function parseHours(text: string): Hours | null {
  const week: Hours = Array(7).fill(null);
  for (const part of text.split("|")) {
    const m = /^\s*([a-z]{3,9})(?:\s*-\s*([a-z]{3,9}))?\s*:\s*(?:closed|([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d))\s*$/i.exec(part);
    if (!m) return null;
    const from = DAYS.indexOf(m[1].slice(0, 3).toLowerCase());
    const to = m[2] ? DAYS.indexOf(m[2].slice(0, 3).toLowerCase()) : from;
    if (from < 0 || to < 0) return null;
    const open = m[3] ? `${m[3]}:${m[4]}` : "", close = m[3] ? `${m[5]}:${m[6]}` : "";
    if (open && open >= close) return null;
    for (let d = from; ; d = (d + 1) % 7) { week[d] = open ? [open, close] : null; if (d === to) break; }
  }
  return week;
}

/** Half-hour collection times on a date (YYYY-MM-DD). The last one is at least 30 minutes before closing. */
export function slotsFor(hours: Hours, date: string): string[] {
  const day = hours[new Date(`${date}T00:00:00Z`).getUTCDay()];
  if (!day) return [];
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const out: string[] = [];
  for (let t = Math.ceil(mins(day[0]) / 30) * 30; t <= mins(day[1]) - 30; t += 30)
    out.push(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
  return out;
}
