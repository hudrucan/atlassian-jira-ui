import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/ui/Icon";

/* ── Empty States (13.5) ── */

/* ── User Menu (avatar dropdown) ─────────────────────────────────── */
export function UserMenu({
  user,
  jiraHost,
  theme,
  onToggleTheme,
  onSettings,
  onSignOut,
  resources,
  currentCloudId,
  onSwitchSite,
}: {
  user: { displayName: string; avatarUrl: string; emailAddress: string; accountId?: string };
  jiraHost: string;
  theme: string;
  onToggleTheme: () => void;
  onSettings: () => void;
  onSignOut: () => void;
  resources?: { id: string; name: string; url: string; avatarUrl?: string }[];
  currentCloudId?: string;
  onSwitchSite?: (cloudId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-zinc-800 transition-colors cursor-pointer"
        aria-label="User menu"
        aria-haspopup="true"
        aria-expanded={open}
      >
        {user.avatarUrl ? (
          <img src={user.avatarUrl} alt="" className="h-7 w-7 rounded-full" />
        ) : (
          <div className="h-7 w-7 rounded-full bg-blue-600 flex items-center justify-center text-xs font-bold text-white">
            {user.displayName.split(" ").map((n) => n[0]).join("").slice(0, 2)}
          </div>
        )}
        <span className="hidden sm:inline text-xs text-zinc-300">{user.displayName}</span>
        <svg className="h-3 w-3 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 mt-1 w-64 rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl z-50">
          {/* User info header */}
          <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-3">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt="" className="h-10 w-10 rounded-full" />
            ) : (
              <div className="h-10 w-10 rounded-full bg-blue-600 flex items-center justify-center text-sm font-bold text-white">
                {user.displayName.split(" ").map((n) => n[0]).join("").slice(0, 2)}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-semibold text-sm text-zinc-100 truncate">{user.displayName}</div>
              {user.emailAddress && <div className="text-xs text-zinc-500 truncate">{user.emailAddress}</div>}
            </div>
          </div>

          {/* Menu items */}
          <div className="py-1">
            {jiraHost && (
              <a
                href={jiraHost && user.accountId ? `${jiraHost}/jira/people/${user.accountId}` : "https://id.atlassian.com/manage-profile/profile-and-visibility"}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer no-underline"
              >
                <span className="w-5 text-center">👤</span> Profile
              </a>
            )}
            <a
              href="https://id.atlassian.com/manage-profile/profile-and-visibility"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer no-underline"
            >
              <span className="w-5 text-center">🔑</span> Account settings
            </a>
            {resources && resources.length > 1 && (
              <div className="border-t border-zinc-800 py-1">
                <div className="px-4 py-1 text-xs text-zinc-500 uppercase tracking-wider">Jira Sites</div>
                {resources.map((site) => (
                  <button
                    key={site.id}
                    onClick={() => { if (onSwitchSite && site.id !== currentCloudId) { onSwitchSite(site.id); setOpen(false); } }}
                    className={`w-full flex items-center gap-3 px-4 py-2 text-sm cursor-pointer text-left ${site.id === currentCloudId ? "text-blue-400 bg-zinc-800/50" : "text-zinc-300 hover:bg-zinc-800"}`}
                  >
                    <span className="w-5 text-center">{site.id === currentCloudId ? "✓" : "○"}</span>
                    {site.name}
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={() => { setOpen(false); onSettings(); }}
              className="w-full flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer text-left"
            >
              <span className="w-5 text-center">⚙</span> Taskara Settings
            </button>
            <button
              onClick={() => { onToggleTheme(); }}
              className="w-full flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer text-left"
            >
              <span className="flex w-5 justify-center"><Icon name={theme === "dark" ? "sun" : "moon"} className="h-4 w-4" /></span> {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>
          </div>

          {/* Sign out */}
          <div className="border-t border-zinc-800 py-1">
            <button
              onClick={() => { setOpen(false); onSignOut(); }}
              className="w-full flex items-center gap-3 px-4 py-2 text-sm text-red-400 hover:bg-zinc-800 cursor-pointer text-left"
            >
              <span className="w-5 text-center">🚪</span> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
