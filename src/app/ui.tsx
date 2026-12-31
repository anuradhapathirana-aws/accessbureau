import { STATUS_LABEL } from "../lib/requests";
export const Messages = ({ q }: { q: Record<string, string | undefined> }) => (
  <>{q.error && <div className="msg error" role="alert">{q.error}</div>}{q.ok && <div className="msg ok" role="status">{q.ok}</div>}</>
);
export const Status = ({ s }: { s: string }) => <span className={`badge s-${s}`}>{STATUS_LABEL[s] ?? s}</span>;
export const when = (d: Date | null) => d ? d.toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "short", timeStyle: "short" }) : "";
