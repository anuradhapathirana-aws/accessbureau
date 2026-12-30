import "./globals.css";
export const metadata = { title: "Access Bureau" };
export const dynamic = "force-dynamic";
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en-GB"><body>{children}</body></html>;
}
