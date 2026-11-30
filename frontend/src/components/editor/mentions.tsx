import { ReactRenderer } from "@tiptap/react";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { API } from "../../lib/api";
import type { JiraUser } from "../../types";

/* ── @mention suggestions ── */

export interface MentionListHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

export const MentionList = forwardRef<MentionListHandle, SuggestionProps<JiraUser>>(function MentionList({ items, command }, ref) {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [items]);

  const select = (i: number) => {
    const user = items[i];
    if (user) command({ id: user.accountId, label: user.displayName });
  };

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") { setIndex((i) => (i + 1) % items.length); return true; }
      if (event.key === "ArrowUp") { setIndex((i) => (i + items.length - 1) % items.length); return true; }
      if (event.key === "Enter" || event.key === "Tab") { select(index); return true; }
      return false;
    },
  }), [items, index]);

  return (
    <div role="listbox" aria-label="Mention suggestions" className="w-64 max-h-64 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-xl">
      {items.length ? items.map((u, i) => (
        <button
          key={u.accountId}
          type="button"
          role="option"
          aria-selected={i === index}
          onMouseDown={(e) => { e.preventDefault(); select(i); }}
          onMouseEnter={() => setIndex(i)}
          className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm cursor-pointer ${i === index ? "bg-zinc-700 text-zinc-100" : "text-zinc-300"}`}
        >
          {u.avatarUrl ? <img src={u.avatarUrl} alt="" className="h-5 w-5 rounded-full" /> : <span className="h-5 w-5 rounded-full bg-zinc-700" />}
          <span className="truncate">{u.displayName}</span>
        </button>
      )) : (
        <div className="px-3 py-2 text-xs text-zinc-500">No matching people</div>
      )}
    </div>
  );
});

/** Suggestion config for TipTap's Mention: searches people who can see the issue. */
export function mentionSuggestion(issueKey?: string): Omit<SuggestionOptions<JiraUser>, "editor"> {
  return {
    char: "@",
    items: async ({ query }) => {
      const params = new URLSearchParams({ query });
      if (issueKey) params.set("issue_key", issueKey);
      try {
        const res = await fetch(`${API}/api/users/search?${params}`);
        return res.ok ? ((await res.json()) as JiraUser[]) : [];
      } catch {
        return [];
      }
    },
    render: () => {
      let component: ReactRenderer<MentionListHandle, SuggestionProps<JiraUser>> | null = null;
      let popup: HTMLDivElement | null = null;
      const place = (props: SuggestionProps<JiraUser>) => {
        const rect = props.clientRect?.();
        if (!popup || !rect) return;
        popup.style.left = `${Math.min(rect.left, window.innerWidth - 272)}px`;
        popup.style.top = `${rect.bottom + 4}px`;
      };
      return {
        onStart: (props) => {
          component = new ReactRenderer(MentionList, { props, editor: props.editor });
          popup = document.createElement("div");
          popup.style.position = "fixed";
          popup.style.zIndex = "80";
          popup.appendChild(component.element);
          document.body.appendChild(popup);
          place(props);
        },
        onUpdate: (props) => {
          component?.updateProps(props);
          if (popup) popup.style.display = "";
          place(props);
        },
        onKeyDown: ({ event }) => {
          if (event.key === "Escape") {
            if (popup) popup.style.display = "none";
            return true; // swallow so the editor isn't cancelled
          }
          return component?.ref?.onKeyDown(event) ?? false;
        },
        onExit: () => {
          popup?.remove();
          component?.destroy();
          popup = null;
          component = null;
        },
      };
    },
  };
}
