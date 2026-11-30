import { Icon } from "./Icon";
import type { IconName } from "./Icon";
import { API } from "../../lib/api";

export function LoadingSpinner({ message = "Loading…" }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3" data-testid="loading-spinner">
      <svg className="animate-spin h-8 w-8 text-blue-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
      </svg>
      <span className="text-sm text-zinc-400">{message}</span>
    </div>
  );
}

/* ── End User Menu ──────────────────────────────────────────────── */

export function ErrorDisplay({ error }: { error: Error }) {
  const is401 = error.message.includes("401") || error.message.includes("Unauthorized") || error.message.includes("Authentication");

  if (is401) {
    return (
      <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
        <span className="text-5xl mb-4">🔒</span>
        <h3 className="text-lg font-semibold text-zinc-200 mb-2">Authentication Required</h3>
        <p className="text-sm text-zinc-400 max-w-md mb-4">
          You need to log in to access Jira data. Use the <strong className="text-zinc-300">Login</strong> button in the header, or enable <strong className="text-zinc-300">API Token</strong> authentication in Settings.
        </p>
        <div className="flex gap-3">
          <a
            href={`${API}/auth/login`}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 no-underline"
          >
            Login with Atlassian
          </a>
          <button
            onClick={() => { const evt = new CustomEvent("navigate-settings"); window.dispatchEvent(evt); }}
            className="rounded-md border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            ⚙ Settings
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <Icon name="alert" className="mb-4 h-10 w-10 text-amber-400" />
      <h3 className="text-lg font-semibold text-zinc-200 mb-2">Something went wrong</h3>
      <p className="text-sm text-zinc-400 max-w-md mb-2">{error.message}</p>
      <button
        onClick={() => window.location.reload()}
        className="mt-2 rounded-md border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
      >
        Reload page
      </button>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: IconName;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center" data-testid="empty-state">
      <Icon name={icon} className="mb-4 h-10 w-10 text-zinc-600" />
      <h3 className="text-lg font-semibold text-zinc-200 mb-1">{title}</h3>
      <p className="text-sm text-zinc-400 max-w-md mb-4">{description}</p>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
