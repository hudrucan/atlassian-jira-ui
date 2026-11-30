export const API = import.meta.env.VITE_API_URL || "";

export const APP_VERSION = __APP_VERSION__;

// Cache durations (staleTime) — data is served from cache while stale, refetched in background
export const CACHE_STATIC = 30 * 60_000; // 30 min — priorities, labels, projects, members (rarely change)

export const CACHE_LIST = 2 * 60_000; // 2 min — issue lists, boards (change moderately)

export const CACHE_DETAIL = 60_000; // 1 min — single issue detail (may be edited)

export const attachmentUrl = (id: string, download = false) =>
  `${API}/api/attachments/${id}/content${download ? "?download=1" : ""}`;

export const thumbnailUrl = (id: string) => `${API}/api/attachments/${id}/thumbnail`;

/** Where an attachment's bytes are: Jira issue attachments by id, others (Confluence) carry a url. */
export const fileUrl = (a: { id: string; url?: string }, download = false) =>
  a.url ? `${API}${a.url}${download ? "?download=1" : ""}` : attachmentUrl(a.id, download);

export async function sendJson(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`);
  }
  return res.json();
}
