import type { MetadataRoute } from "next";
import { rows } from "../lib/db";
import { siteUrl } from "../lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const branches = await rows<{ id: number }>("select id from branches where active order by code");
  return ["/", "/rates", "/buy", "/sell", "/stores", "/contact", "/request", ...branches.map((b) => `/stores/${b.id}`)]
    .map((path) => ({ url: new URL(path, siteUrl()).href }));
}
