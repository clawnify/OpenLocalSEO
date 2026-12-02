// OpenLocalSEO: the API.
//
// `createApp` brings the OpenAPI router, the per-request database wiring, and
// the discovery routes (`/api/openapi.json`, `/llms.txt`) the org's agent
// reads to learn this API, so nothing here documents it twice.

import { createApp, orgId, widgets } from "@clawnify/app";
import { query } from "./db.js";
import type { Env } from "./env.js";
import { counts, registerReviews } from "./routes/reviews.js";
import { deliveryRoutes, registerSetup } from "./routes/setup.js";

const app = createApp<Env>({
  title: "OpenLocalSEO",
  version: "1.0.0",
  description:
    "Google reviews for a local business, answered in its own voice. Reviews come in from Google Business Profile; each gets a drafted reply a person approves. Auto-reply, when turned on, answers only 4 and 5 star reviews within a daily cap.",
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message || String(err) }, 500);
});

registerReviews(app);
registerSetup(app);
app.route("/", deliveryRoutes);

widgets(app, async (c) => {
  const org = orgId(c);
  if (!org) return [];
  const n = await counts(org);
  const newest = await query<{ location_title: string; rating: number; created_time: string }>(
    `SELECT l.title AS location_title, r.rating, r.created_time FROM reviews r JOIN locations l ON l.id = r.location_id
     WHERE r.org_id = ? AND r.status IN ('new', 'flagged') AND l.selected = 1 ORDER BY r.created_time DESC LIMIT 5`,
    [org],
  );
  return [
    { key: "waiting", kind: "metric", title: "Reviews waiting for a reply", value: n.waiting + n.flagged, at: "/", icon: "inbox", color: "blue" },
    { key: "replied-7d", kind: "metric", title: "Replied in the last 7 days", value: n.replied_7d, at: "/replied", icon: "check", color: "green" },
    {
      key: "newest",
      kind: "list",
      title: "Newest without a reply",
      at: "/",
      icon: "inbox",
      color: "blue",
      items: newest.map((r) => ({ label: `${r.rating}★ · ${r.location_title}`, meta: r.created_time.slice(0, 10), at: "/" })),
    },
  ];
});

export default app;
