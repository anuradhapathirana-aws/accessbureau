import { cache } from "react";
import { notFound } from "next/navigation";
import { one } from "../../../lib/db";
import { SiteFrame } from "../../chrome";
import { StoreDetails, storeColumns, mapUrl, type Store } from "../../store-card";
import { StorePhoto } from "../../store-photo";

type Props = { params: Promise<{ id: string }> };
const load = cache(async (raw: string): Promise<Store> => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  return (await one<Store>(`select ${storeColumns} from branches where id=$1 and active`, [id])) ?? notFound();
});

export async function generateMetadata({ params }: Props) {
  const b = await load((await params).id);
  return { title: `${b.name} | Access Bureau`, description: `Access Bureau currency exchange, ${b.address}. Telephone ${b.phone}.` };
}

export default async function Branch({ params }: Props) {
  const b = await load((await params).id);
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
