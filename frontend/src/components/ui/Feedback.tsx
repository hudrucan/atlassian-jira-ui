import { Icon } from "./Icon";
import type { IconName } from "./Icon";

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

export function ErrorDisplay({ error }: { error: Error }) {
  const is401 = error.message.includes("401") || error.message.includes("Unauthorized") || error.message.includes("Authentication");

  if (is401) {
    return (
      <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
        <Icon name="lock" className="mb-4 h-10 w-10 text-zinc-600" />
        <h3 className="text-lg font-semibold text-zinc-200 mb-2">Jira credentials needed</h3>
        <p className="text-sm text-zinc-400 max-w-md mb-4">
          Jira rejected the request. Check the site, email and API token in Settings.
        </p>
        <button
          onClick={() => window.dispatchEvent(new CustomEvent("navigate-settings"))}
          className="flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 cursor-pointer"
        >
          <Icon name="settings" /> Open Settings
        </button>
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
