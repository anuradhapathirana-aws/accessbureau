import { notFound } from "next/navigation";
import { one } from "../../../lib/db";
import { SiteFrame } from "../../chrome";
import { StoreDetails, storeColumns, mapUrl, type Store } from "../../store-card";
import { StorePhoto } from "../../store-photo";

export default async function Branch({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const b = await one<Store>(`select ${storeColumns} from branches where id=$1 and active`, [id]);
  if (!b) notFound();
  return (
    <SiteFrame>
      <div className="branchhead"><div className="wrap"><h1>Access Bureau <span className="y">{b.name}</span></h1></div></div>
      <section className="wrap branchpage">
        <div className="store"><StorePhoto b={b} /><StoreDetails b={b} /></div>
        <iframe title={`Map of ${b.name}`} loading="lazy" src={mapUrl(b.address)} />
      </section>
    </SiteFrame>
  );
}
