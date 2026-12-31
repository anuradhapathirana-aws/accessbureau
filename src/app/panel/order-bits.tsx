import "flag-icons/css/flag-icons.min.css";
import { flagClass } from "../../lib/site";
import type { OrderView } from "../../lib/requests";

export const Flag = ({ code }: { code: string }) => <span className={`${flagClass(code)} flag`} aria-hidden="true" />;

/** Two letters in a circle. The colour comes from the name, so a customer always looks the same. */
export function Initials({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const hue = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  return <span className="initials" aria-hidden="true" style={{ background: `hsl(${hue} 55% 90%)`, color: `hsl(${hue} 60% 26%)` }}>
    {(words[0][0] + (words.length > 1 ? words.at(-1)![0] : "")).toUpperCase()}</span>;
}

const STAGE: Record<OrderView, React.ReactNode> = {
  open: <path d="M3 7h18v13H3zM3 7l3-4h12l3 4M9 12h6" />,
  review: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v6M12 16.500v.1" />,
  booked: <path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4" />,
  serving: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-4 3.500-6 8-6s8 2 8 6" />,
  closed: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 12l3 3 5-6" />,
  all: <path d="M4 6h16M4 12h16M4 18h16" />,
};
export const StageIcon = ({ view }: { view: OrderView }) => <span className="icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{STAGE[view]}</svg></span>;
