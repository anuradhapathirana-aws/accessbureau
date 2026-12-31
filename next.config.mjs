// Page addresses on the previous accessbureau.co.uk site (from its sitemap), so search rankings and bookmarks carry over.
const moved = {
  "/exchange-rates": "/rates",
  "/buy-currency": "/buy",
  "/sell-currency": "/sell",
  "/our-stores": "/stores",
  "/find-branches": "/stores",
  "/order-travel-currency": "/request?type=BUY",
  "/sell-travel-currency": "/request?type=SELL",
};
// Local landing pages with no equivalent here yet. Temporary, so search engines keep the old address until that is decided.
const landing = ["victoria", "liverpool-street", "bishop-gate", "westminster", "london"];

/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  devIndicators: { position: "bottom-right" }, // the staff menu has Sign out at the bottom left
  serverExternalPackages: ["pg", "nodemailer"],
  async redirects() {
    return [
      ...Object.entries(moved).map(([source, destination]) => ({ source, destination, permanent: true })),
      ...landing.map((x) => ({ source: `/currency-exchange-${x}`, destination: "/stores", permanent: false })),
    ];
  },
  // Keep staff pages and customers' private confirmation links out of search results, and out of frames on other
  // websites, where staff or customers could be tricked into pressing a button they cannot see.
  async headers() {
    return ["/panel/:path*", "/confirm/:path*", "/branch/login", "/head-office/login"].map((source) =>
      ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex" },
        { key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }] }));
  },
};
