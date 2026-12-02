// The three screens: the inbox, what has been replied, and settings.

import { useEffect, useState } from "react";
import { ago, api, type Review, type Settings, type Setup } from "./api";
import { Card, Confirm, Empty, Field, inputClass, Pill, primaryClass, quietClass } from "./ui";

function Stars({ n }: { n: number }) {
  return (
    <span className="tnum text-sm font-semibold" aria-label={`${n} out of 5 stars`}>
      {"★".repeat(n)}
      <span className="text-faint">{"★".repeat(Math.max(0, 5 - n))}</span>
    </span>
  );
}

function ReviewHead({ r }: { r: Review }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Stars n={r.rating} />
      <span className="text-sm font-medium">{r.reviewer || "Anonymous"}</span>
      <span className="text-sm text-faint">
        {r.location_title} · {ago(r.created_time)}
      </span>
    </header>
  );
}

function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.ceil(total / 25);
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center gap-2 text-sm text-muted">
      <button type="button" className={quietClass} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="tnum">
        {page} / {pages}
      </span>
      <button type="button" className={quietClass} disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

// ── Inbox ───────────────────────────────────────────────────────────────────

export function Inbox({ drafting, onError, onChanged }: { drafting: boolean; onError: (m: string) => void; onChanged: () => Promise<void> }) {
  const [tab, setTab] = useState<"new" | "flagged">("new");
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);

  async function load(p = page) {
    try {
      const r = await api.reviews(tab, p);
      setReviews(r.reviews);
      setTotal(r.total);
    } catch (e) {
      onError((e as Error).message);
    }
  }
  useEffect(() => {
    setReviews(null);
    void load(page);
  }, [tab, page]);

  function done(id: string) {
    setReviews((rs) => rs?.filter((r) => r.id !== id) ?? null);
    setTotal((t) => t - 1);
    void onChanged();
  }

  return (
    <div className="max-w-3xl">
      <div className="mb-4 flex gap-1" role="tablist">
        {(["new", "flagged"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-sunken" : "text-muted hover:text-foreground"}`}
            onClick={() => {
              setTab(t);
              setPage(1);
            }}
          >
            {t === "new" ? "Waiting" : "Needs you"}
          </button>
        ))}
      </div>
      {!drafting && (
        <p className="mb-4 rounded-lg bg-warning-tint px-4 py-3 text-sm text-warning">
          Drafts need a model key. Add OPENROUTER_API_KEY to this app, or run it on Clawnify. You can still write replies yourself.
        </p>
      )}
      {reviews === null ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : reviews.length === 0 ? (
        <Empty
          title={tab === "new" ? "Every review has a reply" : "Nothing needs you"}
          hint={
            tab === "new"
              ? "New reviews land here within a few hours of being posted."
              : "Reviews a draft should not answer on its own, and replies Google rejected, show up here."
          }
        />
      ) : (
        <div className="space-y-4">
          {reviews.map((r) => (
            <ReviewCard key={r.id} review={r} drafting={drafting} onError={onError} onDone={() => done(r.id)} />
          ))}
          <Pager page={page} total={total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

function ReviewCard({ review, drafting, onError, onDone }: { review: Review; drafting: boolean; onError: (m: string) => void; onDone: () => void }) {
  const [r, setR] = useState(review);
  const [text, setText] = useState(review.draft);
  const [busy, setBusy] = useState<"" | "draft" | "post" | "skip">("");
  const dirty = text !== r.draft;

  async function act(kind: "draft" | "post" | "skip") {
    setBusy(kind);
    onError("");
    try {
      if (kind === "draft") {
        const next = await api.draft(r.id);
        setR(next);
        setText(next.draft);
      } else if (kind === "skip") {
        await api.update(r.id, { status: "skipped" });
        onDone();
      } else {
        const next = await api.reply(r.id, text);
        if (next.status === "replied") onDone();
        else {
          setR(next);
          onError(`Google did not accept the reply: ${next.reply_violation ?? "rejected"}. Rewrite it and post again.`);
        }
      }
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function saveDraft() {
    if (!dirty) return;
    try {
      setR(await api.update(r.id, { draft: text }));
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <article className="card p-5">
      <ReviewHead r={r} />
      <p className="mt-2 whitespace-pre-wrap text-sm">{r.comment || <span className="text-faint">Rating only, no text.</span>}</p>

      {(r.needs_person || r.reply_violation) && (
        <p className="mt-3 text-sm">
          <Pill tone="warning">Needs you</Pill> <span className="text-muted">{r.reply_violation ? `Google: ${r.reply_violation}` : r.needs_person}</span>
        </p>
      )}

      <label className="mt-4 block">
        <span className="sr-only">Your reply</span>
        <textarea
          className={`${inputClass} min-h-28`}
          value={text}
          placeholder={drafting ? "Draft a reply, or write your own." : "Write your reply."}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => void saveDraft()}
        />
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={primaryClass} disabled={!!busy || !text.trim()} onClick={() => void act("post")}>
          {busy === "post" ? "Posting…" : "Post reply"}
        </button>
        {drafting && (
          <button type="button" className={quietClass} disabled={!!busy} onClick={() => void act("draft")}>
            {busy === "draft" ? "Drafting…" : r.draft ? "Draft again" : "Draft a reply"}
          </button>
        )}
        <button type="button" className={`${quietClass} ml-auto`} disabled={!!busy} onClick={() => void act("skip")}>
          Don't reply
        </button>
      </div>
    </article>
  );
}

// ── Replied ─────────────────────────────────────────────────────────────────

export function Replied({ onError, onChanged }: { onError: (m: string) => void; onChanged: () => Promise<void> }) {
  const [by, setBy] = useState<"" | "auto" | "person" | "google">("");
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<Review | null>(null);

  useEffect(() => {
    setReviews(null);
    api
      .reviews("replied", page, by || undefined)
      .then((r) => {
        setReviews(r.reviews);
        setTotal(r.total);
      })
      .catch((e) => onError((e as Error).message));
  }, [by, page]);

  async function takeDown(r: Review) {
    setConfirm(null);
    try {
      await api.takeDown(r.id);
      setReviews((rs) => rs?.filter((x) => x.id !== r.id) ?? null);
      setTotal((t) => t - 1);
      void onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  const filters = [
    ["", "All"],
    ["auto", "Auto-replies"],
    ["person", "By your team"],
    ["google", "Outside this app"],
  ] as const;

  return (
    <div className="max-w-3xl">
      <div className="mb-4 flex flex-wrap gap-1">
        {filters.map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={by === v}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${by === v ? "bg-sunken" : "text-muted hover:text-foreground"}`}
            onClick={() => {
              setBy(v);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {reviews === null ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : reviews.length === 0 ? (
        <Empty title="No replies yet" hint="Replies you post, and auto-replies when they are on, are listed here." />
      ) : (
        <div className="space-y-4">
          {reviews.map((r) => (
            <article key={r.id} className="card p-5">
              <ReviewHead r={r} />
              {r.comment && <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{r.comment}</p>}
              <div className="mt-3 rounded-lg bg-sunken px-4 py-3">
                <p className="text-xs font-medium text-muted">
                  {r.replied_by === "auto" ? "Auto-reply" : r.replied_by === "google" ? "Replied outside this app" : `Replied by ${r.replied_by}`} ·{" "}
                  {ago(r.reply_time)}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm">{r.reply}</p>
              </div>
              <div className="mt-3 flex justify-end">
                <button type="button" className={quietClass} onClick={() => setConfirm(r)}>
                  Take down
                </button>
              </div>
            </article>
          ))}
          <Pager page={page} total={total} onPage={setPage} />
        </div>
      )}
      {confirm && (
        <Confirm
          title="Take this reply down from Google?"
          body="It disappears from your Google profile. The review goes back to To reply, with this text as its draft."
          confirmLabel="Take it down"
          onConfirm={() => void takeDown(confirm)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

// ── Settings ────────────────────────────────────────────────────────────────

export function SettingsScreen({ setup, onError, onChanged }: { setup: Setup; onError: (m: string) => void; onChanged: () => Promise<void> }) {
  const [locations, setLocations] = useState(setup.locations);
  const [s, setS] = useState<Settings>(setup.settings);
  const [busy, setBusy] = useState<"" | "locations" | "save" | "sync">("");
  const [note, setNote] = useState("");

  async function run(kind: typeof busy, fn: () => Promise<void>) {
    setBusy(kind);
    onError("");
    setNote("");
    try {
      await fn();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const refresh = () =>
    run("locations", async () => {
      setLocations((await api.refreshLocations()).locations);
    });

  // Nothing listed yet on a connected account: read them once, without a click.
  useEffect(() => {
    if (setup.connected && locations.length === 0) void refresh();
  }, []);

  const toggle = (id: string, selected: boolean) =>
    run("locations", async () => {
      setLocations((await api.selectLocation(id, selected)).locations);
      await onChanged();
    });

  const save = () =>
    run("save", async () => {
      await api.saveSettings(s);
      await onChanged();
      setNote("Saved.");
    });

  const syncNow = () =>
    run("sync", async () => {
      const r = await api.sync();
      if (r.errors.length) onError(r.errors.join(" "));
      setNote(`Checked ${r.locations} location${r.locations === 1 ? "" : "s"}: ${r.changed} new or changed${r.autoPosted ? `, ${r.autoPosted} auto-replied` : ""}.`);
      await onChanged();
    });

  return (
    <div className="max-w-3xl space-y-6">
      <Card
        title="Locations"
        hint={setup.connected ? "The Google locations this app answers for." : "Connect Google Business Profile in Clawnify's Integrations first."}
        action={
          setup.connected && (
            <button type="button" className={quietClass} disabled={!!busy} onClick={() => void refresh()}>
              {busy === "locations" ? "Reading…" : "Refresh list"}
            </button>
          )
        }
      >
        {locations.length === 0 ? (
          <Empty title="No locations" hint="The connected Google account manages no Business Profile locations, or they have not been read yet." />
        ) : (
          <ul className="divide-y divide-border">
            {locations.map((l) => (
              <li key={l.id} className="flex items-start gap-3 py-3">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-[var(--primary)]"
                  checked={l.selected}
                  disabled={!!busy}
                  aria-label={`Answer reviews for ${l.title}`}
                  onChange={(e) => void toggle(l.id, e.target.checked)}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{l.title}</p>
                  <p className="text-sm text-muted">{[l.category, l.address].filter(Boolean).join(" · ")}</p>
                  {l.last_error && <p className="mt-1 text-sm text-danger">{l.last_error}</p>}
                </div>
                {l.average_rating !== null && (
                  <span className="tnum text-sm text-muted">
                    {l.average_rating.toFixed(1)}★ · {l.total_reviews}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex items-center gap-3 text-sm text-faint">
          <button type="button" className={quietClass} disabled={!!busy || !locations.some((l) => l.selected)} onClick={() => void syncNow()}>
            {busy === "sync" ? "Checking…" : "Check for reviews now"}
          </button>
          <span>
            Last checked {ago(setup.last_sync_at)}
            {setup.next_sync_at ? ` · next ${ago(setup.next_sync_at)}` : ""}
          </span>
        </div>
      </Card>

      <Card title="How replies sound" hint="Every draft is written from this. If your workspace has a pinned offering in Company Knowledge, drafts use that too.">
        <div className="space-y-4">
          <Field label="Your business, in your words" hint="What you do, where, what people come for, and how you talk to them. Add a phone or email if unhappy customers should use it.">
            <textarea
              className={`${inputClass} min-h-32`}
              value={s.voice}
              maxLength={4000}
              onChange={(e) => setS({ ...s, voice: e.target.value })}
            />
          </Field>
          <Field label="Sign replies as" hint="For example: Marco, owner. Leave empty for no signature.">
            <input className={inputClass} value={s.signature} maxLength={120} onChange={(e) => setS({ ...s, signature: e.target.value })} />
          </Field>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-[var(--primary)]"
              checked={s.regulated}
              onChange={(e) => setS({ ...s, regulated: e.target.checked, auto_reply: e.target.checked ? false : s.auto_reply })}
            />
            <span>
              <span className="text-sm font-medium">Health, legal or financial business</span>
              <span className="block text-sm text-muted">Replies never confirm that the reviewer is a patient or client. Auto-reply stays off.</span>
            </span>
          </label>
        </div>
      </Card>

      <Card title="Auto-reply" hint="Off until you turn it on. Only answers 4 and 5 star reviews that arrive after you turn it on.">
        <div className="space-y-4">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-[var(--primary)]"
              checked={s.auto_reply}
              disabled={s.regulated}
              onChange={(e) => setS({ ...s, auto_reply: e.target.checked })}
            />
            <span>
              <span className="text-sm font-medium">Reply to happy reviews on their own</span>
              <span className="block text-sm text-muted">
                A draft that mentions anything sensitive, or breaks a rule, waits for you in To reply instead. Every auto-reply is listed under Replied, where you can take it down.
              </span>
            </span>
          </label>
          {s.auto_reply && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Lowest rating to answer">
                <select className={inputClass} value={s.auto_min_stars} onChange={(e) => setS({ ...s, auto_min_stars: Number(e.target.value) })}>
                  <option value={5}>5 stars only</option>
                  <option value={4}>4 and 5 stars</option>
                </select>
              </Field>
              <Field label="Most per location per day">
                <input
                  type="number"
                  min={1}
                  max={50}
                  className={inputClass}
                  value={s.auto_daily_cap}
                  onChange={(e) => setS({ ...s, auto_daily_cap: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })}
                />
              </Field>
            </div>
          )}
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <button type="button" className={primaryClass} disabled={!!busy} onClick={() => void save()}>
          {busy === "save" ? "Saving…" : "Save settings"}
        </button>
        {note && <span className="text-sm text-muted">{note}</span>}
      </div>
    </div>
  );
}
