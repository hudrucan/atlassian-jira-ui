import { Icon } from "../../components/ui/Icon";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { LoadingSpinner } from "../../components/ui/Feedback";
import { API } from "../../lib/api";
import { usePush } from "../notifications/push";
import { useAgentRunsEnabled } from "../../lib/preferences";
import type { PushStatus } from "../notifications/push";

/* ── Settings Page ───────────────────────────────────────────────── */
export function SettingsPage() {
  const queryClient = useQueryClient();
  const [jiraHost, setJiraHost] = useState("");
  const [jiraEmail, setJiraEmail] = useState("");
  const [jiraToken, setJiraToken] = useState("");
  const [tokenMasked, setTokenMasked] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; server_title?: string; user_display_name?: string } | null>(null);
  const [saveResult, setSaveResult] = useState<{ status: string; changed: string[] } | null>(null);
  const [showToken, setShowToken] = useState(false);

  // Load current settings
  useEffect(() => {
    fetch(`${API}/api/settings`)
      .then((r) => r.json())
      .then((data) => {
        setJiraHost(data.jira_host || "");
        setJiraEmail(data.jira_email || "");
        setTokenMasked(data.jira_api_token_masked || "");
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const body: Record<string, string> = {};
      if (jiraHost) body.jira_host = jiraHost;
      if (jiraEmail) body.jira_email = jiraEmail;
      if (jiraToken) body.jira_api_token = jiraToken;
      const res = await fetch(`${API}/api/settings/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.keys(body).length > 0 ? body : null),
      });
      setTestResult(await res.json());
    } catch {
      setTestResult({ success: false, message: "Failed to reach backend" });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveResult(null);
    setTestResult(null);
    try {
      const body: Record<string, string> = {};
      if (jiraHost) body.jira_host = jiraHost;
      if (jiraEmail) body.jira_email = jiraEmail;
      if (jiraToken) body.jira_api_token = jiraToken;
      const res = await fetch(`${API}/api/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      setSaveResult(data);
      if (data.status === "updated") {
        const refreshRes = await fetch(`${API}/api/settings`);
        const refreshData = await refreshRes.json();
        setTokenMasked(refreshData.jira_api_token_masked || "");
        setJiraToken("");
        setShowToken(false);
        // New credentials: refetch the connection status and every Jira-backed query.
        queryClient.invalidateQueries();
      }
    } catch {
      setSaveResult({ status: "error", changed: [] });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSpinner message="Loading settings..." />;

  const FIELD_CLASS = "w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none";

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="text-2xl font-bold text-zinc-100 mb-6">Settings</h1>

      {/* Jira Connection */}
      <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5 mb-6">
        <h2 className="text-lg font-semibold text-zinc-200 mb-1">Jira Connection</h2>
        <p className="mb-4 text-sm text-zinc-500">Site, email and API token, saved to <code>backend/.env</code>.</p>

        <div className="space-y-4">
          <div>
            <label htmlFor="settings-host" className="block text-sm font-medium text-zinc-300 mb-1">
              Jira Host
            </label>
            <input
              id="settings-host"
              type="url"
              value={jiraHost}
              onChange={(e) => setJiraHost(e.target.value)}
              className={FIELD_CLASS}
              placeholder="https://yourcompany.atlassian.net"
            />
          </div>

          <div>
            <label htmlFor="settings-email" className="block text-sm font-medium text-zinc-300 mb-1">
              Email
            </label>
            <input
              id="settings-email"
              type="email"
              value={jiraEmail}
              onChange={(e) => setJiraEmail(e.target.value)}
              className={FIELD_CLASS}
              placeholder="you@company.com"
            />
          </div>

          <div>
            <label htmlFor="settings-token" className="block text-sm font-medium text-zinc-300 mb-1">
              API Token
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  id="settings-token"
                  type={showToken ? "text" : "password"}
                  value={jiraToken}
                  onChange={(e) => setJiraToken(e.target.value)}
                  className={FIELD_CLASS}
                  placeholder={tokenMasked || "Enter new API token..."}
                />
              </div>
              <button
                onClick={() => setShowToken(!showToken)}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                title={showToken ? "Hide token" : "Show token"}
              >
                <Icon name={showToken ? "eye-off" : "eye"} className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Current: {tokenMasked.length > 20 ? `${tokenMasked.slice(0, 8)}…${tokenMasked.slice(-4)}` : tokenMasked} · <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">Get API token</a>
            </p>
          </div>
        </div>

        {/* Test result */}
        {testResult && (
          <div className={`mt-4 rounded-md px-4 py-3 text-sm ${testResult.success ? "bg-green-900/40 border border-green-700 text-green-300" : "bg-red-900/40 border border-red-700 text-red-300"}`} role="alert">
            <div className="font-medium"><Icon name={testResult.success ? "check-circle" : "x-circle"} className="mr-1.5 inline h-4 w-4 -mt-0.5" />{testResult.message}</div>
            {testResult.server_title && <div className="mt-1 text-xs opacity-80">Server: {testResult.server_title}</div>}
            {testResult.user_display_name && <div className="text-xs opacity-80">User: {testResult.user_display_name}</div>}
          </div>
        )}

        {/* Save result */}
        {saveResult && (
          <div className={`mt-4 rounded-md px-4 py-3 text-sm ${saveResult.status === "updated" ? "bg-green-900/40 border border-green-700 text-green-300" : saveResult.status === "no_changes" ? "bg-zinc-800 border border-zinc-700 text-zinc-400" : "bg-red-900/40 border border-red-700 text-red-300"}`} role="alert">
            {saveResult.status === "updated" && `Updated: ${saveResult.changed.join(", ")}`}
            {saveResult.status === "no_changes" && "No changes to save"}
            {saveResult.status === "error" && "Failed to save settings"}
          </div>
        )}

        {/* Actions */}
        <div className="mt-5 flex gap-3">
          <button
            onClick={handleTest}
            disabled={testing}
            className="rounded-md border border-zinc-600 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
          >
            {testing ? "Testing..." : <><Icon name="plug" className="mr-1.5 inline h-4 w-4 -mt-0.5" />Test Connection</>}
          </button>
          <button
            onClick={handleSave}
            disabled={saving || (!jiraHost && !jiraEmail && !jiraToken)}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving..." : <><Icon name="save" className="mr-1.5 inline h-4 w-4 -mt-0.5" />Save Changes</>}
          </button>
        </div>
      </section>

      {/* Push notifications (this device) */}
      <PushSettings />

      <FeatureSettings />

      {/* App Preferences */}
      <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5">
        <h2 className="text-lg font-semibold text-zinc-200 mb-4">App Preferences</h2>
        <div className="space-y-3 text-sm text-zinc-400">
          <div className="flex items-center justify-between">
            <span>Theme</span>
            <span className="text-zinc-300">Managed via the header theme toggle</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Page size</span>
            <span className="text-zinc-300">50 issues per page</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Cache: static data</span>
            <span className="text-zinc-300">30 min</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Cache: issue lists</span>
            <span className="text-zinc-300">2 min</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Cache: issue detail</span>
            <span className="text-zinc-300">1 min</span>
          </div>
        </div>
      </section>
    </div>
  );
}

/** Optional features, each off until turned on here (saved on this device). */
function FeatureSettings() {
  const [agentRuns, setAgentRuns] = useAgentRunsEnabled();
  return (
    <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5 mb-6" data-testid="feature-settings">
      <h2 className="text-lg font-semibold text-zinc-200 mb-1">Features</h2>
      <p className="mb-4 text-sm text-zinc-400">Optional parts of Taskara. Saved on this device.</p>
      <ul className="divide-y divide-zinc-800">
        <FeatureRow
          name="Agent runs"
          description="Reads the automation bot's comments: its current step on each My work row, and a timeline in the issue panel with the run, PRs, branch and QA results."
          on={agentRuns}
          onChange={setAgentRuns}
        />
      </ul>
    </section>
  );
}

function FeatureRow({ name, description, on, onChange }: { name: string; description: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <li className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-zinc-200">{name}</p>
        <p className="mt-0.5 text-xs text-zinc-500">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`Show ${name.toLowerCase()}`}
        onClick={() => onChange(!on)}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${on ? "bg-blue-600" : "bg-zinc-700"}`}
      >
        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </button>
    </li>
  );
}

const PUSH_STATUS_TEXT: Record<PushStatus, string> = {
  unsupported: "This browser can't receive push notifications here (it needs HTTPS and a service worker).",
  "ios-needs-install": "On iPhone/iPad, add Taskara to the Home Screen (Share → Add to Home Screen) and turn push on from there.",
  denied: "Notifications are blocked for this site in the browser's settings.",
  off: "Off on this device.",
  on: "On for this device.",
};

function PushSettings() {
  const push = usePush();
  const btn = "rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer";
  return (
    <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5 mb-6" data-testid="push-settings">
      <h2 className="text-lg font-semibold text-zinc-200 mb-1">Push notifications</h2>
      <p className="mb-3 text-sm text-zinc-500">
        Mentions, replies, assignments and comments on your issues, even when Taskara is closed. The lock screen shows the
        issue key, who did what and a short excerpt.
      </p>
      <p className="mb-3 text-sm text-zinc-300" data-testid="push-status">{push.status ? PUSH_STATUS_TEXT[push.status] : "Checking…"}</p>
      <div className="flex flex-wrap gap-2">
        {push.status === "off" && (
          <button onClick={push.enable} disabled={push.busy} className={`${btn} bg-blue-600 text-white hover:bg-blue-500`}>
            Turn on for this device
          </button>
        )}
        {push.status === "on" && (
          <>
            <button onClick={push.sendTest} disabled={push.busy} className={`${btn} border border-zinc-700 text-zinc-300 hover:bg-zinc-800`}>
              Send a test
            </button>
            <button onClick={push.disable} disabled={push.busy} className={`${btn} border border-zinc-700 text-zinc-400 hover:bg-zinc-800`}>
              Turn off
            </button>
          </>
        )}
      </div>
      {push.error && <p className="mt-2 text-sm text-red-400" role="alert">{push.error}</p>}
    </section>
  );
}

