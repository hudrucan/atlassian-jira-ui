import { useEffect, useRef } from "react";
import { Icon } from "../../components/ui/Icon";
import type { IconName } from "../../components/ui/Icon";
import { ProjectAvatar, ProjectSearchInput, useProjectPicker } from "../projects/ProjectPicker";
import type { View } from "../../types";

/* ── Sidebar Navigation (13.2) ── */

export function Sidebar({
  open,
  onClose,
  projects,
  currentProject,
  onSelectProject,
  view,
  onSetView,
  onCreateIssue,
  onCreateProject,
}: {
  open: boolean;
  onClose: () => void;
  projects: { key: string; name: string; id: string; avatarUrl?: string }[] | undefined;
  currentProject: string;
  onSelectProject: (key: string) => void;
  view: View;
  onSetView: (v: View) => void;
  onCreateIssue: () => void;
  onCreateProject: () => void;
}) {
  const sidebarRef = useRef<HTMLDivElement>(null);
  const picker = useProjectPicker(projects, 6);
  const current = currentProject ? projects?.find((p) => p.key === currentProject) : undefined;
  // Keep the selected project visible even when it isn't among the recents/results.
  const projectItems = current && !picker.searching && !picker.items.some((p) => p.key === current.key)
    ? [current, ...picker.items]
    : picker.items;

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  const navItems: { id: View; label: string; icon: IconName }[] = [
    { id: "dashboard", label: "Dashboard", icon: "home" },
    { id: "list", label: "List View", icon: "list" },
    { id: "board", label: "Board View", icon: "board" },
    { id: "confluence", label: "Confluence", icon: "file-text" },
    { id: "settings", label: "Settings", icon: "settings" },
    { id: "about", label: "About", icon: "info" },
  ];

  if (!open) {
    return (
      <aside
        ref={sidebarRef}
        className="fixed inset-y-0 left-0 z-50 w-64 -translate-x-full border-r border-zinc-700 bg-zinc-900 lg:hidden"
        role="navigation"
        aria-label="Sidebar navigation"
      />
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" aria-hidden="true" />
      <aside
        ref={sidebarRef}
        className="fixed inset-y-0 left-0 z-50 w-64 translate-x-0 border-r border-zinc-700 bg-zinc-900 lg:relative"
        role="navigation"
        aria-label="Sidebar navigation"
      >
        <div className="flex h-full flex-col overflow-y-auto">
          <div className="flex items-center justify-between border-b border-zinc-700 px-4 py-3">
            <span className="text-sm font-semibold text-zinc-200">Navigation</span>
            <button
              onClick={onClose}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer lg:hidden"
              aria-label="Close sidebar"
            >
              ✕
            </button>
          </div>

          {/* View shortcuts */}
          <div className="px-3 py-3">
            <p className="mb-2 px-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Views</p>
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => { onSetView(item.id); onClose(); }}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors cursor-pointer ${
                  view === item.id
                    ? "bg-blue-600/20 text-blue-400 font-medium"
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                }`}
              >
                <Icon name={item.icon} className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            ))}
          </div>

          {/* Create (not in the header: it crowded narrow screens) */}
          <div className="border-t border-zinc-800 px-3 py-3">
            <p className="mb-2 px-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Create</p>
            {([
              { label: "Create issue", icon: "plus", onClick: onCreateIssue },
              { label: "Create project", icon: "folder", onClick: onCreateProject },
            ] as const).map((item) => (
              <button
                key={item.label}
                onClick={() => { item.onClick(); onClose(); }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
              >
                <Icon name={item.icon} className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            ))}
          </div>

          {/* Projects */}
          <div className="border-t border-zinc-800 px-3 py-3">
            <p className="mb-2 px-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Projects</p>
            <button
              onClick={() => { onSelectProject(""); onClose(); }}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors cursor-pointer ${
                !currentProject ? "bg-blue-600/20 text-blue-400 font-medium" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              All Projects
            </button>
            <div className="my-2">
              <ProjectSearchInput value={picker.query} onChange={picker.setQuery} />
            </div>
            <p className="mb-1 px-1 text-[11px] text-zinc-600">{picker.searching ? "Results" : "Recent"}</p>
            {projectItems.map((p) => (
              <button
                key={p.key}
                onClick={() => { onSelectProject(p.key); onSetView("list"); onClose(); }}
                title={`${p.key} · ${p.name}`}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors cursor-pointer ${
                  currentProject === p.key ? "bg-blue-600/20 text-blue-400 font-medium" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                }`}
              >
                <ProjectAvatar p={p} size="sm" />
                <span className="min-w-0 truncate">{p.name}</span>
              </button>
            ))}
            {!picker.pending && projectItems.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-zinc-500">{picker.searching ? "No projects match." : "Pick a project from search to see it here."}</p>
            )}
            {picker.pending && <p className="px-2 py-1.5 text-xs text-zinc-600">{picker.query.trim() ? "Searching…" : "Loading…"}</p>}
          </div>

        </div>
      </aside>
    </>
  );
}
