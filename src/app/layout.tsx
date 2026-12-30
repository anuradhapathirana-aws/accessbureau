import "./globals.css";
import { siteUrl } from "../lib/site";
export const generateMetadata = () => ({
  metadataBase: new URL(siteUrl()),
  title: "Access Bureau",
  description: "Buy and sell travel money in London with 0% commission. Order online and collect from our Liverpool Street or Victoria Street branch.",
});
export const dynamic = "force-dynamic";
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en-GB"><body>{children}</body></html>;
}
