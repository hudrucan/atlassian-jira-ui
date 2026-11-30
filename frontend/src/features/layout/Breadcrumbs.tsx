import type { View } from "../../types";

/* ── Breadcrumbs (13.3) ── */

export function Breadcrumbs({
  view,
  project,
  projects,
  selectedIssueKey,
  onNavigate,
}: {
  view: View;
  project: string;
  projects: { key: string; name: string; id: string; avatarUrl?: string }[] | undefined;
  selectedIssueKey: string | null;
  onNavigate: (view: View) => void;
}) {
  const projectName = projects?.find((p) => p.key === project)?.name;
  const viewLabels: Record<string, string> = {
    dashboard: "Dashboard",
    list: "List View",
    board: "Board View",
    sprint: "Sprint Dashboard",
    confluence: "Confluence",
    detail: "Detail",
    about: "About",
    settings: "Settings",
  };

  const crumbs: { label: string; onClick?: () => void }[] = [];

  // Home always first
  crumbs.push({ label: "Home", onClick: () => onNavigate("dashboard") });

  // Project context
  if (project && projectName) {
    crumbs.push({ label: `${project} — ${projectName}` });
  }

  // Current view (if not dashboard)
  if (view !== "dashboard") {
    crumbs.push({ label: viewLabels[view] || view, onClick: () => onNavigate(view) });
  }

  // Selected issue
  if (selectedIssueKey) {
    crumbs.push({ label: selectedIssueKey });
  }

  return (
    <nav className="flex items-center gap-1 px-4 sm:px-6 py-1.5 text-xs text-zinc-400 border-b border-zinc-800 overflow-x-auto" aria-label="Breadcrumb">
      {crumbs.map((c, i) => (
        <span key={i} className="flex items-center gap-1 whitespace-nowrap">
          {i > 0 && <span className="text-zinc-600" aria-hidden="true">/</span>}
          {c.onClick && i < crumbs.length - 1 ? (
            <button onClick={c.onClick} className="hover:text-zinc-300 transition-colors cursor-pointer">{c.label}</button>
          ) : (
            <span className={i === crumbs.length - 1 ? "text-zinc-300" : ""}>{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
