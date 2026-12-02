-- The DDL the deploy applies. `clawnify deploy` reconciles THIS file and
-- nothing else, and reconciliation is additive: it adds missing columns and
-- never drops anything, so editing this file in place is safe against a live
-- database. Template repos carry no migrations/ folder: migrations are per
-- deployed instance, tracked in each app's own database.
--
-- LOCAL DEVELOPMENT DOES NOT RECONCILE. `clawnify dev` runs this file as-is,
-- and every CREATE below is IF NOT EXISTS, so adding a column to a table you
-- have already created locally is a silent no-op. Delete
-- .clawnify/.wrangler/state/v3/d1 and restart to pick the change up.

-- How replies sound, and whether the app may post any on its own. One row per
-- organisation. Auto-reply starts off: a person turns it on.
CREATE TABLE IF NOT EXISTS settings (
  org_id            TEXT PRIMARY KEY,
  -- What the business does and how it talks, in the owner's words. Every
  -- draft is written from this plus the Company Knowledge offering, if pinned.
  voice             TEXT NOT NULL DEFAULT '',
  -- Who signs a reply ("Marco, owner"). Empty means unsigned.
  signature         TEXT NOT NULL DEFAULT '',
  -- A clinic, law firm or similar: replies never confirm that the reviewer
  -- was a patient or client, and nothing is ever posted automatically.
  regulated         INTEGER NOT NULL DEFAULT 0,
  auto_reply        INTEGER NOT NULL DEFAULT 0,
  -- When auto-reply was last turned on. It only answers reviews written after
  -- this: the backlog of older unanswered reviews stays for a person.
  auto_since        TEXT,
  -- Lowest star rating auto-reply may answer. Never below 4.
  auto_min_stars    INTEGER NOT NULL DEFAULT 5,
  -- Most replies auto-reply posts per location per day.
  auto_daily_cap    INTEGER NOT NULL DEFAULT 10,
  updated_at        TEXT,
  updated_by        TEXT
);

-- The Business Profile locations the connected Google account manages. Only
-- `selected` ones are synced; a person picks them.
CREATE TABLE IF NOT EXISTS locations (
  -- Google's resource name, locations/{id}.
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  -- accounts/{id}: reviews live under the account, not the location.
  account           TEXT NOT NULL,
  title             TEXT NOT NULL DEFAULT '',
  address           TEXT NOT NULL DEFAULT '',
  category          TEXT NOT NULL DEFAULT '',
  maps_uri          TEXT,
  new_review_uri    TEXT,
  selected          INTEGER NOT NULL DEFAULT 0,
  average_rating    REAL,
  total_reviews     INTEGER,
  last_synced_at    TEXT,
  last_error        TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS locations_org ON locations(org_id, selected);

-- Every review the app has seen, and what happened to it.
--   new      waiting for a person (no reply on Google)
--   flagged  a reply was rejected by Google, or the draft needs a person
--   replied  a reply is on Google (posted here, by auto-reply, or elsewhere)
--   skipped  a person decided not to answer
CREATE TABLE IF NOT EXISTS reviews (
  -- Google's resource name, accounts/{a}/locations/{l}/reviews/{r}.
  id                TEXT PRIMARY KEY,
  -- The last segment of the name: what the API's paths use, since the name
  -- itself carries slashes.
  review_key        TEXT NOT NULL,
  org_id            TEXT NOT NULL,
  location_id       TEXT NOT NULL,
  reviewer          TEXT NOT NULL DEFAULT '',
  rating            INTEGER NOT NULL,
  comment           TEXT NOT NULL DEFAULT '',
  created_time      TEXT NOT NULL,
  updated_time      TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'new',
  -- The reply waiting to be posted, and why a person must look at it.
  draft             TEXT NOT NULL DEFAULT '',
  draft_at          TEXT,
  needs_person      TEXT,
  -- The reply on Google, as Google last reported it.
  reply             TEXT,
  reply_state       TEXT,
  reply_violation   TEXT,
  reply_time        TEXT,
  -- 'auto', a person's email, or 'google' when it was answered outside the app.
  replied_by        TEXT,
  decided_by        TEXT,
  decided_at        TEXT,
  first_seen_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reviews_status ON reviews(org_id, status, created_time);
CREATE UNIQUE INDEX IF NOT EXISTS reviews_key ON reviews(org_id, review_key);
CREATE INDEX IF NOT EXISTS reviews_location ON reviews(location_id, updated_time);

-- The next booked sync. The platform queue is the scheduler: each run books
-- the next one, and page loads re-book it if the chain ever breaks.
CREATE TABLE IF NOT EXISTS sync_schedule (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  org_id            TEXT NOT NULL,
  job_id            TEXT NOT NULL,
  run_at            TEXT NOT NULL,
  last_run_at       TEXT,
  last_result       TEXT
);
