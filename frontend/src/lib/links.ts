import { createContext } from "react";

/**
 * Links to this Jira site that Taskara can open itself: an issue (/browse/KEY, ?selectedIssue=KEY)
 * or a Confluence page (/wiki/…/pages/ID, ?pageId=ID). Anything else stays an external link.
 */
export type InternalTarget = { kind: "issue"; key: string } | { kind: "page"; id: string };

const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export function internalTarget(href: string, jiraHost: string): InternalTarget | null {
  const site = jiraHost ? hostOf(jiraHost) : null;
  if (!site) return null;
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.host !== site) return null;

  const browse = u.pathname.match(/^\/browse\/([A-Z][A-Z0-9_]*-\d+)\/?$/);
  if (browse) return { kind: "issue", key: browse[1] };
  const selected = u.searchParams.get("selectedIssue");
  if (selected && ISSUE_KEY.test(selected)) return { kind: "issue", key: selected };

  if (u.pathname.startsWith("/wiki/")) {
    const page = u.pathname.match(/\/pages\/(\d+)(?:\/|$)/)?.[1] ?? u.searchParams.get("pageId");
    if (page && /^\d+$/.test(page)) return { kind: "page", id: page };
  }
  return null;
}

/** Readable text for a smart-link card: the issue key, the page title from its URL slug, or the URL. */
export function cardLabel(href: string, jiraHost: string): string {
  const target = internalTarget(href, jiraHost);
  if (target?.kind === "issue") return target.key;
  if (target?.kind === "page") {
    try {
      const slug = new URL(href).pathname.match(/\/pages\/\d+\/([^/]+)/)?.[1];
      if (slug) return decodeURIComponent(slug.replace(/\+/g, " "));
    } catch {
      /* fall through */
    }
    return "Confluence page";
  }
  return href;
}

/** Provided by the app shell: open an issue panel / a Confluence page in-app. */
export const LinkRouterContext = createContext<((target: InternalTarget) => void) | null>(null);

/** Click handler for a link: plain clicks on internal targets open in-app; ⌘/Ctrl/middle keep the browser default. */
export function internalLinkClick(open: ((t: InternalTarget) => void) | null, href: string, jiraHost: string) {
  return (e: React.MouseEvent) => {
    if (!open || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = internalTarget(href, jiraHost);
    if (!target) return;
    e.preventDefault();
    open(target);
  };
}
