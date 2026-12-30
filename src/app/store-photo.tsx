import { existsSync } from "node:fs";
import { join } from "node:path";
import { mapUrl, type Store } from "./store-card";

/* eslint-disable @next/next/no-img-element */
/** public/brand/store-<branch ID>.png if there is one, otherwise a map. */
export function StorePhoto({ b }: { b: Store }) {
  const file = `store-${b.code.replace(/[^\w-]/g, "")}.png`;
  return existsSync(join(process.cwd(), "public/brand", file))
    ? <img className="photo" src={`/brand/${file}`} alt={`Access Bureau ${b.name} shop front`} />
    : <iframe title={`Map of ${b.name}`} loading="lazy" src={mapUrl(b.address)} />;
}
