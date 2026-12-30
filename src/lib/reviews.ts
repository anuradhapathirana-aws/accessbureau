import { SITE } from "./site";

export interface Review { author: string; authorUrl: string; photo: string; stars: number; text: string; when: string; url: string; branch: string }
export interface Listing { branch: string; placeId: string; rating?: number; count?: number }

/** Live from Google on every call: Google's terms do not allow reviews or ratings to be cached or stored. */
export async function googleReviews(fetcher: typeof fetch = fetch, key = process.env.GOOGLE_PLACES_API_KEY) {
  const listings: Listing[] = SITE.google.map((g) => ({ ...g }));
  const reviews: Review[] = [];
  if (key) await Promise.all(listings.map(async (l) => {
    try {
      const res = await fetcher(`https://places.googleapis.com/v1/places/${l.placeId}?languageCode=en-GB`, {
        headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "rating,userRatingCount,reviews" },
        cache: "no-store", signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: any = await res.json();
      l.rating = data.rating; l.count = data.userRatingCount;
      // Shown as Google returns them (by relevance). Low ratings are not filtered out.
      for (const r of data.reviews ?? []) reviews.push({
        author: r.authorAttribution?.displayName ?? "Google user", authorUrl: r.authorAttribution?.uri ?? "",
        photo: r.authorAttribution?.photoUri ?? "", stars: r.rating ?? 0, text: r.text?.text ?? "",
        when: r.relativePublishTimeDescription ?? "", url: r.googleMapsUri ?? "", branch: l.branch,
      });
    } catch (e) {
      console.error(`Google reviews for ${l.branch}: ${(e as Error).message}`);
    }
  }));
  return { listings, reviews };
}
