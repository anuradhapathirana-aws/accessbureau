import { googleReviews } from "../lib/reviews";
import { listingUrl, writeReviewUrl } from "../lib/site";

/* eslint-disable @next/next/no-img-element */
export async function Reviews() {
  const { listings, reviews } = await googleReviews();
  return (
    <section className="grey" id="reviews"><div className="wrap">
      <h2 className="center rtitle">Read what our customers say about us</h2>
      <div className="listings">{listings.map((l) => <div className="listing" key={l.placeId}>
        <div>
          <strong>{l.branch}</strong>
          <a href={listingUrl(l.placeId)} target="_blank" rel="noreferrer">
            {l.rating ? <><span className="stars">★</span> {l.rating.toFixed(1)} from {l.count?.toLocaleString("en-GB")} reviews on Google</> : "Read reviews on Google"}</a>
        </div>
        <a className="write" href={writeReviewUrl(l.placeId)} target="_blank" rel="noreferrer">Write a review</a>
      </div>)}</div>
      {reviews.length > 0 && <>
        <div className="reviews" tabIndex={0} aria-label="Google reviews">{reviews.map((r, i) => <article key={i}>
          <div className="who">
            {r.photo && <img src={r.photo} alt="" width={36} height={36} referrerPolicy="no-referrer" />}
            <div><a href={r.authorUrl || r.url} target="_blank" rel="noreferrer">{r.author}</a><small>{r.when}</small></div>
          </div>
          <div className="stars" aria-label={`${r.stars} out of 5`}>{"★".repeat(r.stars)}<span>{"★".repeat(5 - r.stars)}</span></div>
          <p>{r.text}</p>
          <small>{r.branch}</small>
        </article>)}</div>
        <p className="attribution">Reviews from <span translate="no">Google Maps</span>, sorted by relevance.</p>
      </>}
    </div></section>
  );
}
