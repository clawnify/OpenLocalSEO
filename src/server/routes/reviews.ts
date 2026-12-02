// The review inbox: list reviews, draft a reply, edit it, post it, take it down.
//
// Drafting is open to every caller, the org's agent included. Posting and
// taking a reply down are public acts on Google, so only a person may do them
// through this API; auto-reply posts from the sync, inside its own limits.

import { caller, createRoute, orgId, PageQuery, pagedResponse, pageParams, user, z } from "@clawnify/app";
import { get, query, run } from "../db.js";
import { fail, NO_ORG, now, ok, PERSON_CALLERS, type App } from "../env.js";
import * as gbp from "../gbp.js";
import { lintReply } from "../lint.js";
import { draftFor, postAndRecord, recentReplies } from "../sync.js";

const STATUS = ["new", "flagged", "replied", "skipped"] as const;

const ReviewSchema = z
  .object({
    id: z.string().openapi({ description: "The review's id in this app's paths" }),
    name: z.string().openapi({ description: "Google's review name, accounts/{a}/locations/{l}/reviews/{r}" }),
    location_id: z.string(),
    location_title: z.string().nullable(),
    reviewer: z.string(),
    rating: z.number().int(),
    comment: z.string(),
    created_time: z.string(),
    status: z.enum(STATUS),
    draft: z.string(),
    draft_at: z.string().nullable(),
    needs_person: z.string().nullable().openapi({ description: "Why a person must decide before this goes out" }),
    reply: z.string().nullable(),
    reply_state: z.string().nullable(),
    reply_violation: z.string().nullable(),
    reply_time: z.string().nullable(),
    replied_by: z.string().nullable().openapi({ description: "'auto', a person's email, or 'google' when answered elsewhere" }),
    decided_at: z.string().nullable(),
  })
  .openapi("Review");

const COLS = `r.review_key AS id, r.id AS name, r.location_id, l.title AS location_title, r.reviewer, r.rating, r.comment, r.created_time, r.status,
  r.draft, r.draft_at, r.needs_person, r.reply, r.reply_state, r.reply_violation, r.reply_time, r.replied_by, r.decided_at`;

const one = (key: string, org: string) =>
  get(`SELECT ${COLS} FROM reviews r LEFT JOIN locations l ON l.id = r.location_id WHERE r.review_key = ? AND r.org_id = ?`, [key, org]);

/** Google's full review name for a key, or null. */
const nameOf = async (key: string, org: string) =>
  (await get<{ id: string }>(`SELECT id FROM reviews WHERE review_key = ? AND org_id = ?`, [key, org]))?.id ?? null;

const IdParam = z.object({ id: z.string().min(1).max(200).openapi({ description: "The review's id, as the list returns it" }) });

const who = (c: Parameters<typeof user>[0]) => user(c)?.email ?? user(c)?.id ?? "person";

export function registerReviews(app: App) {
  const list = createRoute({
    method: "get",
    path: "/api/reviews",
    tags: ["Reviews"],
    summary: "Reviews by status",
    description: "new: waiting for a reply. flagged: a person must decide, or Google rejected the reply. replied, skipped: done.",
    request: {
      query: PageQuery.extend({
        status: z.enum(STATUS).optional().openapi({ description: "Default new" }),
        location_id: z.string().optional(),
        by: z.enum(["auto", "person", "google"]).optional().openapi({ description: "With status=replied: who replied" }),
      }),
    },
    responses: { 200: pagedResponse("reviews", ReviewSchema), 403: fail("No organisation") },
  });

  app.openapi(list, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    const q = c.req.valid("query");
    const { page, limit, offset, search } = pageParams(q);
    const status = q.status ?? "new";
    const where = ["r.org_id = ?", "r.status = ?"];
    const args: unknown[] = [org, status];
    if (q.location_id) where.push("r.location_id = ?"), args.push(q.location_id);
    if (search) where.push("(r.comment LIKE ? OR r.reviewer LIKE ?)"), args.push(`%${search}%`, `%${search}%`);
    if (q.by === "auto") where.push("r.replied_by = 'auto'");
    if (q.by === "google") where.push("r.replied_by = 'google'");
    if (q.by === "person") where.push("r.replied_by NOT IN ('auto', 'google')");
    // Newest first: a fresh review is the one worth answering today, and a
    // business that installs this usually has years of unanswered ones behind it.
    const order = status === "new" || status === "flagged" ? "r.created_time DESC" : "COALESCE(r.decided_at, r.reply_time) DESC";
    const reviews = await query(
      `SELECT ${COLS} FROM reviews r LEFT JOIN locations l ON l.id = r.location_id WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...args, limit, offset],
    );
    const total = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM reviews r WHERE ${where.join(" AND ")}`, args);
    return c.json({ reviews, total: Number(total?.n ?? 0), page, limit } as never, 200);
  });

  const draft = createRoute({
    method: "post",
    path: "/api/reviews/{id}/draft",
    tags: ["Reviews"],
    summary: "Write a draft reply",
    description: "Writes a new draft from the business's voice and offering, replacing any draft. Never posts it.",
    request: { params: IdParam },
    responses: { 200: ok("The review with its draft", ReviewSchema), 403: fail("No organisation"), 404: fail("Not found"), 502: fail("The model failed") },
  });

  app.openapi(draft, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    const id = c.req.valid("param").id;
    const name = await nameOf(id, org);
    if (!name) return c.json({ error: "No such review" }, 404);
    try {
      await draftFor(c.env, org, name);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
    return c.json((await one(id, org)) as never, 200);
  });

  const update = createRoute({
    method: "patch",
    path: "/api/reviews/{id}",
    tags: ["Reviews"],
    summary: "Edit the draft, or skip the review",
    request: {
      params: IdParam,
      body: {
        required: true,
        content: {
          "application/json": {
            schema: z.object({
              draft: z.string().max(4096).optional(),
              status: z.enum(["new", "skipped"]).optional().openapi({ description: "skipped: no reply. new: back to the inbox." }),
            }),
          },
        },
      },
    },
    responses: { 200: ok("The review", ReviewSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("Already replied") },
  });

  app.openapi(update, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    const id = c.req.valid("param").id;
    const b = c.req.valid("json");
    const row = await get<{ id: string; status: string }>(`SELECT id, status FROM reviews WHERE review_key = ? AND org_id = ?`, [id, org]);
    if (!row) return c.json({ error: "No such review" }, 404);
    if (b.status && row.status === "replied") return c.json({ error: "This review already has a reply on Google. Take it down first." }, 409);
    if (b.draft !== undefined) await run(`UPDATE reviews SET draft = ?, draft_at = ? WHERE id = ?`, [b.draft, now(), row.id]);
    if (b.status) await run(`UPDATE reviews SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?`, [b.status, who(c), now(), row.id]);
    return c.json((await one(id, org)) as never, 200);
  });

  const reply = createRoute({
    method: "post",
    path: "/api/reviews/{id}/reply",
    tags: ["Reviews"],
    summary: "Post the reply on Google",
    description:
      "Posts the text as the business's public reply, replacing any reply. A person only: an agent drafts, a person posts. The reply must pass the app's checks (no stock phrases, no reviewer name, not a copy of a recent reply).",
    request: { params: IdParam, body: { required: true, content: { "application/json": { schema: z.object({ text: z.string().min(1).max(4096) }) } } } },
    responses: {
      200: ok("The review, replied or flagged by Google", ReviewSchema),
      403: fail("Not a person, or no organisation"),
      404: fail("Not found"),
      422: fail("The reply breaks a rule"),
      502: fail("Google refused"),
    },
  });

  app.openapi(reply, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    if (!PERSON_CALLERS.includes(caller(c))) return c.json({ error: "Only a person can post a reply. Save it as a draft instead." }, 403);
    const id = c.req.valid("param").id;
    const text = c.req.valid("json").text;
    const r = await get<{ id: string; reviewer: string; location_id: string }>(
      `SELECT id, reviewer, location_id FROM reviews WHERE review_key = ? AND org_id = ?`,
      [id, org],
    );
    if (!r) return c.json({ error: "No such review" }, 404);
    const recent = (await recentReplies(r.location_id)).filter((x) => x.trim() !== text.trim());
    const problems = lintReply({ reply: text, reviewer: r.reviewer, recent });
    if (problems.length) return c.json({ error: problems.join(" ") }, 422);
    try {
      await postAndRecord(c.env, org, r.id, text, who(c));
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
    return c.json((await one(id, org)) as never, 200);
  });

  const takeDown = createRoute({
    method: "delete",
    path: "/api/reviews/{id}/reply",
    tags: ["Reviews"],
    summary: "Take the reply down from Google",
    description: "A person only. The review goes back to the inbox with the removed text as its draft.",
    request: { params: IdParam },
    responses: { 200: ok("The review", ReviewSchema), 403: fail("Not a person"), 404: fail("Not found"), 502: fail("Google refused") },
  });

  app.openapi(takeDown, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    if (!PERSON_CALLERS.includes(caller(c))) return c.json({ error: "Only a person can take a reply down." }, 403);
    const id = c.req.valid("param").id;
    const r = await get<{ id: string }>(`SELECT id FROM reviews WHERE review_key = ? AND org_id = ?`, [id, org]);
    if (!r) return c.json({ error: "No such review" }, 404);
    try {
      await gbp.deleteReply(c.env, org, r.id);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
    await run(
      `UPDATE reviews SET status = 'new', draft = COALESCE(reply, ''), reply = NULL, reply_state = NULL, reply_violation = NULL,
         reply_time = NULL, replied_by = NULL, decided_by = ?, decided_at = ? WHERE id = ?`,
      [who(c), now(), r.id],
    );
    return c.json((await one(id, org)) as never, 200);
  });

  const overview = createRoute({
    method: "get",
    path: "/api/overview",
    tags: ["Reviews"],
    summary: "Counts for the inbox",
    responses: {
      200: ok(
        "Counts",
        z.object({
          waiting: z.number(),
          flagged: z.number(),
          replied_7d: z.number(),
          auto_7d: z.number(),
          locations: z.number(),
          average_rating: z.number().nullable(),
          total_reviews: z.number(),
          last_synced_at: z.string().nullable(),
        }),
      ),
      403: fail("No organisation"),
    },
  });

  app.openapi(overview, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    return c.json((await counts(org)) as never, 200);
  });
}

export async function counts(org: string) {
  const week = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const n = await get<Record<string, number | null>>(
    `SELECT
       SUM(CASE WHEN r.status = 'new' THEN 1 ELSE 0 END) AS waiting,
       SUM(CASE WHEN r.status = 'flagged' THEN 1 ELSE 0 END) AS flagged,
       SUM(CASE WHEN r.status = 'replied' AND r.replied_by != 'google' AND r.decided_at > ? THEN 1 ELSE 0 END) AS replied_7d,
       SUM(CASE WHEN r.status = 'replied' AND r.replied_by = 'auto' AND r.decided_at > ? THEN 1 ELSE 0 END) AS auto_7d
     FROM reviews r JOIN locations l ON l.id = r.location_id AND l.selected = 1 WHERE r.org_id = ?`,
    [week, week, org],
  );
  const loc = await get<Record<string, number | string | null>>(
    `SELECT COUNT(*) AS n, SUM(total_reviews) AS total,
       SUM(average_rating * total_reviews) / NULLIF(SUM(total_reviews), 0) AS avg, MAX(last_synced_at) AS synced
     FROM locations WHERE org_id = ? AND selected = 1`,
    [org],
  );
  return {
    waiting: Number(n?.waiting ?? 0),
    flagged: Number(n?.flagged ?? 0),
    replied_7d: Number(n?.replied_7d ?? 0),
    auto_7d: Number(n?.auto_7d ?? 0),
    locations: Number(loc?.n ?? 0),
    average_rating: loc?.avg == null ? null : Math.round(Number(loc.avg) * 10) / 10,
    total_reviews: Number(loc?.total ?? 0),
    last_synced_at: (loc?.synced as string) ?? null,
  };
}
