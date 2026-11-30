import { useJiraHost } from "../../lib/jira";

/** Small helper: renders a ↗ link to open something in Jira */
export function OpenInJira({ path, className = "" }: { path: string; className?: string }) {
  const host = useJiraHost();
  if (!host) return null;
  return (
    <a
      href={`${host}${path}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-zinc-500 hover:text-blue-400 transition-colors ${className}`}
      title="Open in Jira"
      aria-label="Open in Jira"
      onClick={(e) => e.stopPropagation()}
    >
      ↗
    </a>
  );
}
