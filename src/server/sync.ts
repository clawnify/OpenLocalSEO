// Bringing reviews in, and posting replies out.
//
// A sync reads each selected location's reviews newest change first and stops
// at the first one it already has unchanged, so a daily run costs one page per
// location. Auto-reply, when a person has turned it on, runs at the end of a
// sync and only ever answers 4 and 5 star reviews the drafter found nothing
// to worry about, up to a daily cap per location.

import { draftReply } from "./ai.js";
import { DEFAULT_REGULATED, DEFAULT_SIGNATURE, DEFAULT_VOICE } from "./defaults.js";
import { get, query, run } from "./db.js";
import { now, type Bindings } from "./env.js";
import * as gbp from "./gbp.js";

export interface Settings {
  voice: string;
  signature: string;
  regulated: boolean;
  auto_reply: boolean;
  auto_since: string | null;
  auto_min_stars: number;
  auto_daily_cap: number;
  updated_at: string | null;
  updated_by: string | null;
}

export async function readSettings(org: string): Promise<Settings> {
  const r = await get<Record<string, unknown>>(`SELECT * FROM settings WHERE org_id = ?`, [org]);
  return {
    voice: r ? String(r.voice ?? "") : DEFAULT_VOICE,
    signature: r ? String(r.signature ?? "") : DEFAULT_SIGNATURE,
    regulated: r ? !!r.regulated : DEFAULT_REGULATED,
    auto_reply: !!r?.auto_reply,
    auto_since: (r?.auto_since as string) ?? null,
    auto_min_stars: Math.max(4, Number(r?.auto_min_stars ?? 5)),
    auto_daily_cap: Number(r?.auto_daily_cap ?? 10),
    updated_at: (r?.updated_at as string) ?? null,
    updated_by: (r?.updated_by as string) ?? null,
  };
}

interface LocationRow {
  id: string;
  account: string;
  title: string;
  category: string;
}

/** Pull in the accounts' locations. New ones start unselected. */
export async function refreshLocations(env: Bindings, org: string): Promise<number> {
  const accounts = await gbp.listAccounts(env, org);
  let n = 0;
  for (const a of accounts) {
    for (const l of await gbp.listLocations(env, org, a.name)) {
      n++;
      await run(
        `INSERT INTO locations (id, org_id, account, title, address, category, maps_uri, new_review_uri, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET account = excluded.account, title = excluded.title, address = excluded.address,
           category = excluded.category, maps_uri = excluded.maps_uri, new_review_uri = excluded.new_review_uri`,
        [
          l.name,
          org,
          a.name,
          l.title ?? "",
          gbp.addressOf(l),
          l.categories?.primaryCategory?.displayName ?? "",
          l.metadata?.mapsUri ?? null,
          l.metadata?.newReviewUri ?? null,
          now(),
        ],
      );
    }
  }
  return n;
}

/** Store one review as Google has it. Returns whether anything changed. */
async function upsertReview(org: string, location: string, r: gbp.Review): Promise<boolean> {
  const existing = await get<{ updated_time: string; reply_time: string | null; status: string; comment: string }>(
    `SELECT updated_time, reply_time, status, comment FROM reviews WHERE id = ?`,
    [r.name],
  );
  const reply = r.review_reply ?? null;
  const replyTime = reply?.update_time ?? null;
  const comment = gbp.originalText(r.comment);
  if (existing && existing.updated_time === r.update_time && existing.reply_time === replyTime && existing.comment === comment) return false;

  const reviewer = r.reviewer?.is_anonymous ? "" : (r.reviewer?.display_name ?? "");
  const violation = reply ? gbp.violationOf(reply) : null;
  if (!existing) {
    await run(
      `INSERT INTO reviews (id, review_key, org_id, location_id, reviewer, rating, comment, created_time, updated_time, status,
         reply, reply_state, reply_violation, reply_time, replied_by, first_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.name,
        r.name.split("/").pop()!,
        org,
        location,
        reviewer,
        gbp.stars(r.star_rating),
        comment,
        r.create_time,
        r.update_time,
        reply ? (violation ? "flagged" : "replied") : "new",
        reply?.comment ?? null,
        reply?.review_reply_state ?? null,
        violation,
        replyTime,
        reply ? "google" : null,
        now(),
      ],
    );
    return true;
  }
  // The review was edited, or its reply changed outside the app. A reply that
  // disappeared puts the review back in the inbox; a skipped one stays skipped
  // unless the reviewer edited it.
  const edited = existing.updated_time !== r.update_time;
  const status = reply
    ? violation
      ? "flagged"
      : "replied"
    : existing.status === "skipped" && !edited
      ? "skipped"
      : existing.status === "flagged" && !edited
        ? "flagged"
        : "new";
  await run(
    `UPDATE reviews SET reviewer = ?, rating = ?, comment = ?, updated_time = ?, status = ?,
       reply = ?, reply_state = ?, reply_violation = ?, reply_time = ?,
       replied_by = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(replied_by, 'google') END,
       draft = CASE WHEN ? THEN '' ELSE draft END
     WHERE id = ?`,
    [
      reviewer,
      gbp.stars(r.star_rating),
      comment,
      r.update_time,
      status,
      reply?.comment ?? null,
      reply?.review_reply_state ?? null,
      violation,
      replyTime,
      reply?.comment ?? null,
      edited ? 1 : 0,
      r.name,
    ],
  );
  return true;
}

/** Read one location's reviews until the ones we already have. */
async function syncLocation(env: Bindings, org: string, loc: LocationRow): Promise<number> {
  let cursor: string | undefined;
  let changed = 0;
  let first: gbp.ReviewPage | null = null;
  for (let page = 0; page < 40; page++) {
    const p = await gbp.reviewPage(env, org, loc.account, loc.id, cursor);
    first ??= p;
    let stale = 0;
    for (const r of p.reviews) {
      if (await upsertReview(org, loc.id, r)) changed++;
      else stale++;
    }
    // A whole page of reviews we already had means the rest is older still.
    if (stale === p.reviews.length || !p.next_cursor) break;
    cursor = p.next_cursor;
  }
  await run(`UPDATE locations SET average_rating = ?, total_reviews = ?, last_synced_at = ?, last_error = NULL WHERE id = ?`, [
    first?.average_rating ?? null,
    first?.total_review_count ?? null,
    now(),
    loc.id,
  ]);
  return changed;
}

/** Replies already on Google for a location, newest first: drafts must not repeat them. */
export async function recentReplies(location: string): Promise<string[]> {
  const rows = await query<{ reply: string }>(
    `SELECT reply FROM reviews WHERE location_id = ? AND reply IS NOT NULL AND reply != '' ORDER BY reply_time DESC LIMIT 12`,
    [location],
  );
  return rows.map((r) => r.reply);
}

interface ReviewRow {
  id: string;
  org_id: string;
  location_id: string;
  reviewer: string;
  rating: number;
  comment: string;
  status: string;
}

/** Draft a reply for one review and store it. */
export async function draftFor(env: Bindings, org: string, reviewId: string) {
  const r = await get<ReviewRow>(`SELECT * FROM reviews WHERE id = ? AND org_id = ?`, [reviewId, org]);
  if (!r) throw new Error("No such review");
  const loc = await get<LocationRow>(`SELECT id, account, title, category FROM locations WHERE id = ?`, [r.location_id]);
  const s = await readSettings(org);
  const d = await draftReply(env, {
    business: loc?.title ?? "",
    category: loc?.category ?? "",
    voice: s.voice,
    signature: s.signature,
    regulated: s.regulated,
    review: { reviewer: r.reviewer, rating: r.rating, comment: r.comment },
    recent: await recentReplies(r.location_id),
  });
  // A draft the model or the checks flag moves the review to "Needs you".
  await run(
    `UPDATE reviews SET draft = ?, needs_person = ?, draft_at = ?,
       status = CASE WHEN ? IS NOT NULL AND status = 'new' THEN 'flagged' ELSE status END
     WHERE id = ?`,
    [d.reply, d.needsPerson, now(), d.needsPerson, r.id],
  );
  return d;
}

/**
 * Post a reply and record what Google said. Google moderates replies after
 * accepting them, so a reply can come back rejected: then the review goes to
 * `flagged` with Google's reason, for a person to rewrite.
 */
export async function postAndRecord(env: Bindings, org: string, reviewId: string, text: string, by: string) {
  const reply = await gbp.postReply(env, org, reviewId, text.trim());
  const violation = gbp.violationOf(reply);
  const rejected = violation !== null || reply.review_reply_state === "REJECTED";
  await run(
    `UPDATE reviews SET status = ?, reply = ?, reply_state = ?, reply_violation = ?, reply_time = ?, replied_by = ?,
       draft = '', needs_person = ?, decided_by = ?, decided_at = ? WHERE id = ? AND org_id = ?`,
    [
      rejected ? "flagged" : "replied",
      reply.comment ?? text.trim(),
      reply.review_reply_state ?? null,
      violation ?? (rejected ? "Google rejected the reply" : null),
      reply.update_time ?? now(),
      by,
      rejected ? "Google rejected the reply: rewrite it" : null,
      by,
      now(),
      reviewId,
      org,
    ],
  );
  return { rejected, violation, state: reply.review_reply_state ?? null };
}

/** Auto-reply's share of one sync. Every rule here holds whatever the model says. */
async function autoReply(env: Bindings, org: string, s: Settings): Promise<{ posted: number; held: number }> {
  if (!s.auto_reply || s.regulated || !s.auto_since) return { posted: 0, held: 0 };
  const day = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const candidates = await query<ReviewRow>(
    `SELECT r.* FROM reviews r JOIN locations l ON l.id = r.location_id
     WHERE r.org_id = ? AND l.selected = 1 AND r.status = 'new' AND r.rating >= ? AND r.created_time >= ?
       AND r.draft_at IS NULL
     ORDER BY r.created_time ASC LIMIT 50`,
    [org, Math.max(4, s.auto_min_stars), s.auto_since],
  );
  let posted = 0;
  let held = 0;
  for (const r of candidates) {
    const today = await get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM reviews WHERE location_id = ? AND replied_by = 'auto' AND decided_at > ?`,
      [r.location_id, day],
    );
    if (Number(today?.n ?? 0) >= s.auto_daily_cap) continue;
    const d = await draftFor(env, org, r.id);
    if (d.needsPerson || !d.reply) {
      held++;
      continue; // moved to "Needs you" with its draft and the reason
    }
    const result = await postAndRecord(env, org, r.id, d.reply, "auto");
    if (!result.rejected) posted++;
  }
  return { posted, held };
}

/** Reviews this recent arrive with a draft. Older ones are drafted on request. */
const PREDRAFT_DAYS = 30;
const PREDRAFT_PER_SYNC = 10;

/**
 * Draft the recent reviews nobody has drafted yet, so the inbox opens on
 * replies to read rather than empty boxes. Bounded by age and count: a new
 * install can have years of unanswered reviews, and those cost a click each.
 */
async function draftRecent(env: Bindings, org: string): Promise<number> {
  if (!env.OPENROUTER_API_KEY) return 0;
  const since = new Date(Date.now() - PREDRAFT_DAYS * 24 * 3600 * 1000).toISOString();
  const rows = await query<{ id: string }>(
    `SELECT r.id FROM reviews r JOIN locations l ON l.id = r.location_id
     WHERE r.org_id = ? AND l.selected = 1 AND r.status IN ('new', 'flagged') AND r.draft = '' AND r.draft_at IS NULL
       AND r.reply_violation IS NULL AND r.created_time >= ?
     ORDER BY r.created_time DESC LIMIT ?`,
    [org, since, PREDRAFT_PER_SYNC],
  );
  for (const r of rows) await draftFor(env, org, r.id);
  return rows.length;
}

export interface SyncResult {
  locations: number;
  changed: number;
  autoPosted: number;
  autoHeld: number;
  drafted: number;
  errors: string[];
}

export async function syncAll(env: Bindings, org: string): Promise<SyncResult> {
  const locs = await query<LocationRow>(`SELECT id, account, title, category FROM locations WHERE org_id = ? AND selected = 1`, [org]);
  const res: SyncResult = { locations: locs.length, changed: 0, autoPosted: 0, autoHeld: 0, drafted: 0, errors: [] };
  for (const l of locs) {
    try {
      res.changed += await syncLocation(env, org, l);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      res.errors.push(`${l.title}: ${msg}`);
      await run(`UPDATE locations SET last_error = ? WHERE id = ?`, [msg.slice(0, 500), l.id]);
    }
  }
  // Three stars or less is a person's call, whether or not anyone has drafted
  // a reply yet: it goes to "Needs you" instead of waiting among the happy ones.
  await run(
    `UPDATE reviews SET status = 'flagged', needs_person = COALESCE(needs_person, rating || '-star review')
     WHERE org_id = ? AND status = 'new' AND rating <= 3`,
    [org],
  );
  try {
    const a = await autoReply(env, org, await readSettings(org));
    res.autoPosted = a.posted;
    res.autoHeld = a.held;
  } catch (e) {
    res.errors.push(`Auto-reply: ${e instanceof Error ? e.message : String(e)}`);
  }
  // After auto-reply, which drafts its own candidates and skips drafted ones.
  try {
    res.drafted = await draftRecent(env, org);
  } catch (e) {
    res.errors.push(`Drafts: ${e instanceof Error ? e.message : String(e)}`);
  }
  return res;
}

// ── Scheduling ──────────────────────────────────────────────────────────────
//
// The platform queue is the scheduler: each run books the next one, so the
// cadence needs no cron config. Nothing starts the chain on a fresh install,
// and a failure can stop a run from booking its successor, so the request path
// is the watchdog: loading the app re-books a missing or dead booking.

/** Hours between syncs. Replies within a day are what the practitioners measure. */
const EVERY_HOURS = 6;
const OVERDUE_GRACE_MS = 15 * 60 * 1000;

async function book(env: Bindings, org: string, origin: string, runAt: Date) {
  try {
    const { enqueueJob } = await import("@clawnify/queue");
    const job = await enqueueJob(env, {
      targetUrl: `${origin}/api/sync/run`,
      payload: { org },
      runAt,
      // The host is in the key: the queue dedupes per org, and two copies of
      // this app in one org must not share a booking.
      idempotencyKey: `local-seo-sync-${new URL(origin).host}-${runAt.toISOString().slice(0, 16)}`,
      maxAttempts: 3,
    });
    await run(
      `INSERT INTO sync_schedule (id, org_id, job_id, run_at) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET org_id = excluded.org_id, job_id = excluded.job_id, run_at = excluded.run_at`,
      [org, job.id, runAt.toISOString()],
    );
  } catch {
    // An unavailable queue must not fail the request that noticed the gap.
  }
}

/** Book the next sync if none is alive. `afterRun` books the next slot unconditionally. */
export async function ensureScheduled(env: Bindings, org: string, origin: string, opts: { afterRun?: boolean } = {}) {
  if (!env.CLAWNIFY_TOKEN) return;
  const selected = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM locations WHERE org_id = ? AND selected = 1`, [org]);
  if (!Number(selected?.n)) return;
  const b = await get<{ job_id: string; run_at: string }>(`SELECT job_id, run_at FROM sync_schedule WHERE id = 1`);
  const nowMs = Date.now();
  if (b && Date.parse(b.run_at) > nowMs) return;
  if (opts.afterRun) return book(env, org, origin, new Date(nowMs + EVERY_HOURS * 3600 * 1000));
  if (b && nowMs - Date.parse(b.run_at) < OVERDUE_GRACE_MS) return;
  if (b) {
    try {
      const { getJob } = await import("@clawnify/queue");
      const job = await getJob(env, b.job_id);
      if (job.status === "pending" || job.status === "queued") return;
    } catch {
      // Unknown counts as dead.
    }
  }
  return book(env, org, origin, new Date());
}

export async function lastRun() {
  return get<{ run_at: string; last_run_at: string | null; last_result: string | null }>(
    `SELECT run_at, last_run_at, last_result FROM sync_schedule WHERE id = 1`,
  );
}

export async function recordRun(result: SyncResult) {
  await run(`UPDATE sync_schedule SET last_run_at = ?, last_result = ? WHERE id = 1`, [now(), JSON.stringify(result)]);
}
