// The shell: three screens, and a setup checklist until the first sync.

import { useEffect, useState } from "react";
import { AppNav, reportLocation, type AppNavItem } from "@clawnify/app/client";
import { ago, api, type Overview, type Setup } from "./api";
import { Inbox, Replied, SettingsScreen } from "./screens";
import { primaryClass } from "./ui";

type View = "inbox" | "replied" | "settings";

const PATHS: Record<View, string> = { inbox: "/", replied: "/replied", settings: "/settings" };

const TITLES: Record<View, [string, string]> = {
  inbox: ["To reply", "Google reviews without a reply, newest first. Recent ones arrive with a drafted answer. Nothing is posted until you post it."],
  replied: ["Replied", "Every reply on Google, who wrote it, and auto-replies you can take down."],
  settings: ["Settings", "Your Google locations, how replies sound, and auto-reply."],
};

/** Which screen an incoming path means: the dashboard deep-links by path and restores it on reload. */
function viewFromPath(): View {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return (Object.keys(PATHS) as View[]).find((v) => PATHS[v] === path) ?? "inbox";
}

export function App() {
  const [view, setView] = useState<View>(viewFromPath);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const [o, s] = await Promise.all([api.overview(), api.setup()]);
      setOverview(o);
      setSetup(s);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);

  function go(next: View) {
    setView(next);
    setError("");
    reportLocation(PATHS[next]);
  }

  const nav: AppNavItem[] = [
    { id: "inbox", label: "To reply", href: "/", icon: "inbox", color: "blue", count: overview ? overview.waiting + overview.flagged : undefined },
    { id: "replied", label: "Replied", href: "/replied", icon: "check-square", color: "green" },
    { id: "settings", label: "Settings", href: "/settings", icon: "settings", color: "violet" },
  ];

  const selected = setup?.locations.filter((l) => l.selected).length ?? 0;
  // Not gated on the connection: reviews already read stay workable while it is reconnected.
  const setupDone = selected > 0 && !!overview?.last_synced_at;
  const [title, subtitle] = TITLES[view];

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <AppNav title="OpenLocalSEO" icon="star" groups={[{ items: nav }]} active={view} onNavigate={(item) => go(item.id as View)} />

      <main className="min-w-0 flex-1 p-6 md:p-8">
        <h1 className="text-[1.375rem] font-semibold tracking-[-0.01em]">{title}</h1>
        <p className="mt-1 text-sm text-muted">{subtitle}</p>
        {overview && setupDone && view === "inbox" && (
          <p className="mt-1 text-sm text-faint">
            {overview.average_rating !== null && (
              <>
                <span className="tnum">{overview.average_rating.toFixed(1)}</span>★ over <span className="tnum">{overview.total_reviews}</span> reviews ·{" "}
              </>
            )}
            Checked {ago(overview.last_synced_at)} · <span className="tnum">{overview.replied_7d}</span> replied this week
          </p>
        )}

        {error && <div className="mt-6 rounded-lg bg-danger-tint px-4 py-3 text-sm text-danger">{error}</div>}

        <div className="mt-6">
          {overview === null || setup === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : view === "inbox" && !setupDone ? (
            <SetupSteps setup={setup} selected={selected} onGo={go} onError={setError} onDone={refresh} />
          ) : view === "inbox" ? (
            <Inbox drafting={setup.drafting} onError={setError} onChanged={refresh} />
          ) : view === "replied" ? (
            <Replied onError={setError} onChanged={refresh} />
          ) : (
            <SettingsScreen setup={setup} onError={setError} onChanged={refresh} />
          )}
        </div>
      </main>
    </div>
  );
}

/** First run: a checklist with one step open, until the first sync. */
function SetupSteps({
  setup,
  selected,
  onGo,
  onError,
  onDone,
}: {
  setup: Setup;
  selected: number;
  onGo: (v: View) => void;
  onError: (m: string) => void;
  onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function firstSync() {
    setBusy(true);
    onError("");
    try {
      const r = await api.sync();
      if (r.errors.length) onError(r.errors.join(" "));
      await onDone();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const steps = [
    {
      done: setup.connected,
      title: "Connect Google Business Profile",
      body: "Sign in with the Google account that manages your business on Maps, in Clawnify's Integrations. The app never sees the password or the token.",
      action: (
        <a className={`${primaryClass} mt-3 inline-block`} href="https://app.clawnify.com/settings/integrations" target="_blank" rel="noreferrer">
          Open Integrations
        </a>
      ),
    },
    {
      done: selected > 0,
      title: "Pick your locations",
      body: "Choose which of your Google locations this app answers for.",
      action: (
        <button type="button" className={`${primaryClass} mt-3`} onClick={() => onGo("settings")}>
          Pick locations
        </button>
      ),
    },
    {
      done: false,
      title: "Bring in your reviews",
      body: "Reads every review of the locations you picked. After that it checks every few hours on its own.",
      action: (
        <button type="button" className={`${primaryClass} mt-3`} disabled={busy} onClick={() => void firstSync()}>
          {busy ? "Reading reviews…" : "Read reviews"}
        </button>
      ),
    },
  ];
  const openIndex = steps.findIndex((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section className="card max-w-3xl p-6">
      <h2 className="text-[1.375rem] font-semibold tracking-[-0.01em]">
        Get set up · <span className="tnum">{doneCount} / {steps.length}</span> steps
      </h2>
      <ol className="mt-4 divide-y divide-border">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3 py-4">
            <span
              aria-hidden
              className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs ${
                s.done ? "bg-success-tint text-success" : "text-faint shadow-[inset_0_0_0_1px_var(--border)]"
              }`}
            >
              {s.done ? "✓" : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-semibold ${s.done ? "text-muted" : ""}`}>{s.title}</p>
              {i === openIndex && (
                <>
                  <p className="mt-1 text-sm text-muted">{s.body}</p>
                  {s.action}
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
