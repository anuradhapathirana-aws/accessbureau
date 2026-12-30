// Company details shown on the public site. Check these before going live.
export const SITE = {
  address: ["Second Floor Genesis House", "1-2 The Grange, High Street,", "Westerham, England, TN16 1AH"],
  companyNumber: "08311059",
  orderPhone: "0207 828 2747", // for orders over £3,000
  // WhatsApp and social links are from the old site's code: confirm they are still in use.
  whatsapp: "447715006605",
  social: { facebook: "https://www.facebook.com/profile.php?id=100089796757594", instagram: "https://www.instagram.com/accessbureaufx/",
    linkedin: "https://www.linkedin.com/company/access-bureau-limited/about/", twitter: "https://twitter.com/AccessBureaufx" },
  links: { cookie: "", privacy: "", terms: "" },                      // paste policy page links
  trustpilot: "https://uk.trustpilot.com/search?query=Access%20Bureau",
  // Google listings. Place IDs may be stored; reviews and ratings may not, so they are fetched live.
  google: [
    { branch: "Liverpool Street", placeId: "ChIJXW89GAQddkgRdXyy4azQC9A" },
    { branch: "Victoria Street", placeId: "ChIJ_6n5ByEFdkgRwcFUPdpaAT8" },
  ],
};
/** Public address of the site, used in the sitemap and page metadata. */
export const siteUrl = () => process.env.APP_URL || "http://localhost:3000";
export const FLAG: Record<string, string> = { EUR: "eu", XCD: "ag", XOF: "sn" };
export const flagClass = (code: string) => `fi fis fi-${FLAG[code] ?? code.slice(0, 2).toLowerCase()}`;
export const writeReviewUrl = (placeId: string) => `https://search.google.com/local/writereview?placeid=${placeId}`;
export const listingUrl = (placeId: string) => `https://www.google.com/maps/search/?api=1&query=Access+Bureau&query_place_id=${placeId}`;
