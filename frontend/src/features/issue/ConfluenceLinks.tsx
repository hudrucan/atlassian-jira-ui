import { useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { Icon } from "../../components/ui/Icon";
import { API, CACHE_DETAIL } from "../../lib/api";
import { LinkRouterContext } from "../../lib/links";
import type { IssueConfluenceLink } from "../../types";

/** Confluence pages linked to the issue (Jira remote links); they open in Taskara's Confluence view. */
export function ConfluenceLinks({ issueKey }: { issueKey: string }) {
  const open = useContext(LinkRouterContext);
  const { data: links } = useQuery({
    queryKey: ["issue-confluence", issueKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/issues/${issueKey}/confluence`);
      if (!res.ok) return [];
      return res.json() as Promise<IssueConfluenceLink[]>;
    },
    staleTime: CACHE_DETAIL,
  });
  if (!links?.length) return null;
  return (
    <div data-testid="confluence-links">
      <label className="mb-2 block text-xs text-zinc-500">Confluence pages ({links.length})</label>
      <ul className="space-y-1">
        {links.map((l) => (
          <li key={l.id}>
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!open || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                open({ kind: "page", id: l.pageId });
              }}
              className="flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-sm text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
            >
              <Icon name="file-text" className="h-4 w-4 shrink-0 text-blue-400" />
              <span className="truncate">{l.title}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
