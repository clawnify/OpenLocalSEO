// Google Business Profile, through the org's connection. Every call goes
// through the platform's connection broker, so the Google credential never
// reaches this app.
//
// Shapes were read from live responses (2026-12-02): top-level fields arrive in
// snake_case, Google's nested objects keep their camelCase.

import { connect } from "@clawnify/connections";
import type { Bindings } from "./env.js";

export const SERVICE = "google_business_profile";

const A = (name: string) => `GOOGLE_BUSINESS_PROFILE_${name}`;

function client(env: Bindings, org: string) {
  return connect(SERVICE, env, { orgId: org });
}

async function run<T>(env: Bindings, org: string, action: string, args: Record<string, unknown>): Promise<T> {
  return (await client(env, org).run(A(action), args)) as T;
}

export interface Account {
  name: string; // accounts/{id}
  account_name: string; // the display name
  type: string;
}

export interface Location {
  name: string; // locations/{id}
  title: string | null;
  categories?: { primaryCategory?: { displayName?: string } } | null;
  storefront_address?: { addressLines?: string[]; locality?: string; postalCode?: string } | null;
  metadata?: { mapsUri?: string; newReviewUri?: string } | null;
}

export type StarRating = "ONE" | "TWO" | "THREE" | "FOUR" | "FIVE" | "STAR_RATING_UNSPECIFIED";

export interface Reply {
  comment: string;
  update_time?: string | null;
  review_reply_state?: string | null;
  policy_violation?: unknown;
}

export interface Review {
  name: string; // accounts/{a}/locations/{l}/reviews/{r}
  reviewer?: { display_name?: string | null; is_anonymous?: boolean | null } | null;
  star_rating: StarRating;
  comment?: string | null;
  create_time: string;
  update_time: string;
  review_reply?: Reply | null;
}

export interface ReviewPage {
  reviews: Review[];
  average_rating?: number | null;
  total_review_count?: number | null;
  next_cursor?: string | null;
  has_more?: boolean | null;
}

const STARS: Record<StarRating, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, STAR_RATING_UNSPECIFIED: 0 };
export const stars = (r: StarRating) => STARS[r] ?? 0;

/** Every account the connected Google user can manage. */
export async function listAccounts(env: Bindings, org: string): Promise<Account[]> {
  const out: Account[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 10; i++) {
    const page = await run<{ accounts?: Account[]; next_cursor?: string | null }>(env, org, "GET_ACCOUNTS", {
      page_size: 20,
      ...(cursor ? { cursor } : {}),
    });
    out.push(...(page.accounts ?? []));
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return out;
}

const LOCATION_FIELDS = "name,title,storefrontAddress,categories,metadata";

/** The locations under one account. */
export async function listLocations(env: Bindings, org: string, account: string): Promise<Location[]> {
  const out: Location[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 20; i++) {
    const page = await run<{ locations?: Location[]; next_cursor?: string | null }>(env, org, "LIST_LOCATIONS", {
      account_name: account,
      read_mask: LOCATION_FIELDS,
      page_size: 100,
      ...(cursor ? { cursor } : {}),
    });
    out.push(...(page.locations ?? []));
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return out;
}

/** One page of a location's reviews, newest change first. */
export async function reviewPage(env: Bindings, org: string, account: string, location: string, cursor?: string): Promise<ReviewPage> {
  const page = await run<ReviewPage>(env, org, "GET_REVIEWS", {
    location_name: `${account}/${location}`,
    order_by: "updateTime desc",
    page_size: 50,
    ...(cursor ? { cursor } : {}),
  });
  return { ...page, reviews: page.reviews ?? [] };
}

/** One review as Google holds it now, reply included. */
export async function getReview(env: Bindings, org: string, review: string): Promise<Review | null> {
  const page = await run<ReviewPage & { review?: Review }>(env, org, "GET_REVIEWS", { review_name: review });
  return page.review ?? page.reviews?.[0] ?? null;
}

/** Create or replace the business's public reply. Google moderates it afterwards. */
export async function postReply(env: Bindings, org: string, review: string, comment: string): Promise<Reply> {
  const data = await run<Reply & { review_reply?: Reply }>(env, org, "UPDATE_REVIEW_REPLY", { review_name: review, comment });
  return data.review_reply ?? data;
}

/** Take the business's reply down. */
export async function deleteReply(env: Bindings, org: string, review: string): Promise<void> {
  await run(env, org, "DELETE_REVIEW_REPLY", { review_name: review });
}

/**
 * The reviewer's own words. Google sends a review written in another language
 * than the account's as "(Translated by Google) …\n\n(Original)\n…", in
 * either order; the owner answers the original, so only that is kept.
 */
export function originalText(comment: string | null | undefined): string {
  const text = (comment ?? "").trim();
  const at = text.indexOf("(Original)");
  if (at === -1) return text;
  let original = text.slice(at + "(Original)".length);
  const cut = original.indexOf("(Translated by Google)");
  if (cut !== -1) original = original.slice(0, cut);
  return original.trim() || text;
}

export function addressOf(l: Location): string {
  const a = l.storefront_address;
  if (!a) return "";
  return [...(a.addressLines ?? []), [a.postalCode, a.locality].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/** Google's verdict on a reply, as one line, or null when it raised nothing. */
export function violationOf(r: Reply): string | null {
  const v = r.policy_violation;
  if (v == null || v === "") return null;
  return typeof v === "string" ? v : JSON.stringify(v).slice(0, 300);
}
