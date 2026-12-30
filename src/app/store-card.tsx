import Link from "next/link";

export interface Store { id: number; code: string; name: string; address: string; phone: string; opening_hours: string }
export const storeColumns = "id,code,name,address,phone,opening_hours";

/** Contact details and Buy/Sell buttons, shared by the store list and the branch page. */
export function StoreDetails({ b }: { b: Store }) {
  return (<>
    <div className="info">
      <h3>Access Bureau {b.name}</h3>
      <p><span aria-hidden="true">📞</span><a href={`tel:${b.phone.replace(/\s/g, "")}`}>{b.phone}</a></p>
      <p><span aria-hidden="true">📍</span>{b.address}</p>
      <p><span aria-hidden="true">🕘</span>{b.opening_hours.split("|").map((s) => s.trim()).join("\n")}</p>
    </div>
    <div className="bs"><Link className="b" href={`/request?type=BUY&branch=${b.id}`}>Buy</Link><Link className="b s" href={`/request?type=SELL&branch=${b.id}`}>Sell</Link></div>
  </>);
}
export const mapUrl = (address: string) => `https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed`;
