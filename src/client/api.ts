// One fetch wrapper. Auth is the platform's job at the perimeter, so there is
// no token to attach and no login to build here.

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export type Status = "new" | "flagged" | "replied" | "skipped";

export interface Review {
  id: string;
  name: string;
  location_id: string;
  location_title: string | null;
  reviewer: string;
  rating: number;
  comment: string;
  created_time: string;
  status: Status;
  draft: string;
  draft_at: string | null;
  needs_person: string | null;
  reply: string | null;
  reply_state: string | null;
  reply_violation: string | null;
  reply_time: string | null;
  replied_by: string | null;
  decided_at: string | null;
}

export interface Location {
  id: string;
  account: string;
  title: string;
  address: string;
  category: string;
  maps_uri: string | null;
  new_review_uri: string | null;
  selected: boolean;
  average_rating: number | null;
  total_reviews: number | null;
  last_synced_at: string | null;
  last_error: string | null;
}

export interface Settings {
  voice: string;
  signature: string;
  regulated: boolean;
  auto_reply: boolean;
  auto_min_stars: number;
  auto_daily_cap: number;
}

export interface Setup {
  connected: boolean;
  drafting: boolean;
  locations: Location[];
  settings: Settings & { updated_at: string | null };
  next_sync_at: string | null;
  last_sync_at: string | null;
}

export interface Overview {
  waiting: number;
  flagged: number;
  replied_7d: number;
  auto_7d: number;
  locations: number;
  average_rating: number | null;
  total_reviews: number;
  last_synced_at: string | null;
}

export interface SyncResult {
  locations: number;
  changed: number;
  autoPosted: number;
  autoHeld: number;
  drafted: number;
  errors: string[];
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  overview: () => request<Overview>("/api/overview"),
  setup: () => request<Setup>("/api/setup"),

  reviews: (status: Status, page = 1, by?: "auto" | "person" | "google") =>
    request<{ reviews: Review[]; total: number; page: number }>(
      `/api/reviews?status=${status}&page=${page}&limit=25${by ? `&by=${by}` : ""}`,
    ),
  draft: (id: string) => request<Review>(`/api/reviews/${id}/draft`, { method: "POST" }),
  update: (id: string, body: { draft?: string; status?: "new" | "skipped" }) => request<Review>(`/api/reviews/${id}`, json("PATCH", body)),
  reply: (id: string, text: string) => request<Review>(`/api/reviews/${id}/reply`, json("POST", { text })),
  takeDown: (id: string) => request<Review>(`/api/reviews/${id}/reply`, { method: "DELETE" }),

  refreshLocations: () => request<{ locations: Location[] }>("/api/locations/refresh", { method: "POST" }),
  selectLocation: (id: string, selected: boolean) =>
    request<{ locations: Location[] }>(`/api/locations/${id.replace(/^locations\//, "")}`, json("PATCH", { selected })),

  saveSettings: (s: Settings) => request<{ ok: boolean }>("/api/settings", json("PUT", s)),
  sync: () => request<SyncResult>("/api/sync", { method: "POST" }),
};

/** "3h ago", "2d ago". Relative because the inbox is about how long people wait. */
export function ago(iso: string | null): string {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 0) return `in ${Math.ceil(-s / 3600)}h`;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
