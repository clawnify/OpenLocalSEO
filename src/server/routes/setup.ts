// Everything before the inbox: is Google connected, which locations to watch,
// how replies sound and whether auto-reply may post, and the sync itself.

import { Hono } from "hono";
import { caller, createRoute, orgId, user, z } from "@clawnify/app";
import { isConnected } from "@clawnify/connections";
import { verifyDelivery } from "@clawnify/queue";
import { get, query, run } from "../db.js";
import { fail, NO_ORG, now, ok, PERSON_CALLERS, type App, type Env } from "../env.js";
import { SERVICE } from "../gbp.js";
import { ensureScheduled, lastRun, readSettings, recordRun, refreshLocations, syncAll } from "../sync.js";

const LocationSchema = z
  .object({
    id: z.string(),
    account: z.string(),
    title: z.string(),
    address: z.string(),
    category: z.string(),
    maps_uri: z.string().nullable(),
    new_review_uri: z.string().nullable(),
    selected: z.boolean(),
    average_rating: z.number().nullable(),
    total_reviews: z.number().nullable(),
    last_synced_at: z.string().nullable(),
    last_error: z.string().nullable(),
  })
  .openapi("Location");

const SettingsSchema = z
  .object({
    voice: z.string().max(4000).openapi({ description: "What the business does and how the owner talks, in their words" }),
    signature: z.string().max(120),
    regulated: z.boolean().openapi({ description: "Health, legal or financial: replies never confirm a client relationship, and auto-reply stays off" }),
    auto_reply: z.boolean(),
    auto_min_stars: z.number().int().min(4).max(5),
    auto_daily_cap: z.number().int().min(1).max(50),
  })
  .openapi("Settings");

const listLocations = async (org: string) =>
  (await query<Record<string, unknown>>(`SELECT * FROM locations WHERE org_id = ? ORDER BY title`, [org])).map((l) => ({
    ...l,
    selected: !!l.selected,
  }));

export function registerSetup(app: App) {
  const status = createRoute({
    method: "get",
    path: "/api/setup",
    tags: ["Setup"],
    summary: "Connection, locations, settings and the sync schedule",
    responses: {
      200: ok(
        "Where setup stands",
        z.object({
          connected: z.boolean(),
          drafting: z.boolean().openapi({ description: "Whether a model key is available to write drafts" }),
          locations: z.array(LocationSchema),
          settings: SettingsSchema.extend({ updated_at: z.string().nullable() }),
          next_sync_at: z.string().nullable(),
          last_sync_at: z.string().nullable(),
        }),
      ),
      403: fail("No organisation"),
    },
  });

  app.openapi(status, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    let connected = false;
    try {
      connected = await isConnected(SERVICE, c.env, org);
    } catch {
      // No broker locally: shown as not connected.
    }
    // Loading the app is the scheduler's watchdog (see sync.ts).
    if (connected) await ensureScheduled(c.env, org, new URL(c.req.url).origin);
    const s = await readSettings(org);
    const sched = await lastRun();
    return c.json(
      {
        connected,
        drafting: !!c.env.OPENROUTER_API_KEY,
        locations: await listLocations(org),
        settings: {
          voice: s.voice,
          signature: s.signature,
          regulated: s.regulated,
          auto_reply: s.auto_reply,
          auto_min_stars: s.auto_min_stars,
          auto_daily_cap: s.auto_daily_cap,
          updated_at: s.updated_at,
        },
        next_sync_at: sched?.run_at ?? null,
        last_sync_at: sched?.last_run_at ?? null,
      } as never,
      200,
    );
  });

  const refresh = createRoute({
    method: "post",
    path: "/api/locations/refresh",
    tags: ["Setup"],
    summary: "Read the locations the connected Google account manages",
    responses: { 200: ok("Locations", z.object({ locations: z.array(LocationSchema) })), 403: fail("No organisation"), 502: fail("Google refused") },
  });

  app.openapi(refresh, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    try {
      await refreshLocations(c.env, org);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
    return c.json({ locations: await listLocations(org) } as never, 200);
  });

  const select = createRoute({
    method: "patch",
    path: "/api/locations/{id}",
    tags: ["Setup"],
    summary: "Watch a location, or stop watching it",
    request: {
      params: z.object({ id: z.string().openapi({ description: "The digits after locations/" }) }),
      body: { required: true, content: { "application/json": { schema: z.object({ selected: z.boolean() }) } } },
    },
    responses: { 200: ok("Locations", z.object({ locations: z.array(LocationSchema) })), 403: fail("No organisation"), 404: fail("Not found") },
  });

  app.openapi(select, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    const id = `locations/${c.req.valid("param").id.replace(/^locations\//, "")}`;
    const done = await get(`SELECT id FROM locations WHERE id = ? AND org_id = ?`, [id, org]);
    if (!done) return c.json({ error: "No such location" }, 404);
    await run(`UPDATE locations SET selected = ? WHERE id = ?`, [c.req.valid("json").selected ? 1 : 0, id]);
    await ensureScheduled(c.env, org, new URL(c.req.url).origin);
    return c.json({ locations: await listLocations(org) } as never, 200);
  });

  const save = createRoute({
    method: "put",
    path: "/api/settings",
    tags: ["Setup"],
    summary: "How replies sound, and auto-reply",
    description: "A person only. Auto-reply answers only 4 and 5 star reviews written after it was turned on, and never for a regulated business.",
    request: { body: { required: true, content: { "application/json": { schema: SettingsSchema } } } },
    responses: { 200: ok("Saved", z.object({ ok: z.boolean() })), 403: fail("Not a person"), 422: fail("Not allowed") },
  });

  app.openapi(save, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    if (!PERSON_CALLERS.includes(caller(c))) return c.json({ error: "Only a person can change these settings." }, 403);
    const b = c.req.valid("json");
    if (b.auto_reply && b.regulated) return c.json({ error: "Auto-reply stays off for health, legal and financial businesses." }, 422);
    const before = await readSettings(org);
    const since = b.auto_reply ? (before.auto_reply ? before.auto_since : now()) : null;
    await run(
      `INSERT INTO settings (org_id, voice, signature, regulated, auto_reply, auto_since, auto_min_stars, auto_daily_cap, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(org_id) DO UPDATE SET voice = excluded.voice, signature = excluded.signature, regulated = excluded.regulated,
         auto_reply = excluded.auto_reply, auto_since = excluded.auto_since, auto_min_stars = excluded.auto_min_stars,
         auto_daily_cap = excluded.auto_daily_cap, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      [org, b.voice, b.signature, b.regulated ? 1 : 0, b.auto_reply ? 1 : 0, since, b.auto_min_stars, b.auto_daily_cap, now(), user(c)?.email ?? null],
    );
    return c.json({ ok: true }, 200);
  });

  const syncNow = createRoute({
    method: "post",
    path: "/api/sync",
    tags: ["Setup"],
    summary: "Read new reviews now",
    description: "Reads every watched location's new reviews. Runs auto-reply too when it is on.",
    responses: {
      200: ok("What changed", z.object({ locations: z.number(), changed: z.number(), autoPosted: z.number(), autoHeld: z.number(), drafted: z.number(), errors: z.array(z.string()) })),
      403: fail("No organisation"),
    },
  });

  app.openapi(syncNow, async (c) => {
    const org = orgId(c);
    if (!org) return c.json(NO_ORG, 403);
    const result = await syncAll(c.env, org);
    await recordRun(result);
    await ensureScheduled(c.env, org, new URL(c.req.url).origin);
    return c.json(result, 200);
  });
}

/**
 * The queue's delivery: a plain route, public at the perimeter (clawnify.json
 * api.public_routes) and admitted only with the queue's signature. It is not in
 * the OpenAPI list, so no agent is taught to call it.
 */
export const deliveryRoutes = new Hono<Env>();

deliveryRoutes.post("/api/sync/run", async (c) => {
  const body = await c.req.text();
  const signed = await verifyDelivery(body, {
    signature: c.req.header("X-Queue-Signature"),
    timestamp: c.req.header("X-Queue-Timestamp"),
    keyId: c.req.header("X-Queue-Key-Id"),
  });
  if (!signed) return c.json({ error: "Not a queue delivery" }, 401);
  // The org comes from the booking, never from the body: a delivery only says "now".
  const booked = await get<{ org_id: string }>(`SELECT org_id FROM sync_schedule WHERE id = 1`);
  if (!booked) return c.json({ ok: true, skipped: "nothing booked" });
  const origin = new URL(c.req.url).origin;
  try {
    const result = await syncAll(c.env, booked.org_id);
    await recordRun(result);
    return c.json({ ok: true, ...result });
  } finally {
    // A failed run still books its successor.
    await ensureScheduled(c.env, booked.org_id, origin, { afterRun: true });
  }
});
