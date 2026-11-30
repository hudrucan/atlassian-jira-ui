import { Icon } from "../../components/ui/Icon";
import { useEffect, useState } from "react";

import { LoadingSpinner } from "../../components/ui/Feedback";
import { API } from "../../lib/api";

/* ── Settings Page ───────────────────────────────────────────────── */
export function SettingsPage() {
  const [jiraHost, setJiraHost] = useState("");
  const [jiraEmail, setJiraEmail] = useState("");
  const [jiraToken, setJiraToken] = useState("");
  const [tokenMasked, setTokenMasked] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [clientSecretMasked, setClientSecretMasked] = useState("");
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [apiTokenEnabled, setApiTokenEnabled] = useState(true);
  const [oauthEnabled, setOauthEnabled] = useState(true);
  const [appEnv, setAppEnv] = useState("development");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; server_title?: string; user_display_name?: string } | null>(null);
  const [saveResult, setSaveResult] = useState<{ status: string; changed: string[] } | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [showClientSecret, setShowClientSecret] = useState(false);

  // Load current settings
  useEffect(() => {
    fetch(`${API}/api/settings`)
      .then((r) => r.json())
      .then((data) => {
        setJiraHost(data.jira_host || "");
        setJiraEmail(data.jira_email || "");
        setTokenMasked(data.jira_api_token_masked || "");
        setClientId(data.atlassian_client_id || "");
        setClientSecretMasked(data.atlassian_client_secret_masked || "");
        setOauthConfigured(data.oauth_configured || false);
        setApiTokenEnabled(data.auth_api_token_enabled ?? true);
        setOauthEnabled(data.auth_oauth_enabled ?? true);
        setAppEnv(data.app_env || "development");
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
      if (clientId) body.atlassian_client_id = clientId;
      if (clientSecret) body.atlassian_client_secret = clientSecret;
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
        setClientSecretMasked(refreshData.atlassian_client_secret_masked || "");
        setOauthConfigured(refreshData.oauth_configured || false);
        setJiraToken("");
        setClientSecret("");
        setShowToken(false);
        setShowClientSecret(false);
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

      {/* Auth mode explanation + toggles */}
      <section className="rounded-lg border border-blue-900/50 bg-blue-950/20 p-4 mb-6 text-sm text-zinc-300">
        <h3 className="font-semibold text-zinc-200 mb-3">Authentication Methods</h3>
        <p className="mb-3 text-zinc-400">
          {appEnv === "production"
            ? "Production mode — only OAuth authentication is available."
            : "Both methods can coexist. OAuth takes priority when a user is logged in; API Token is the fallback."}
        </p>

        <div className="space-y-3">
          {/* API Token toggle — hidden in production */}
          {appEnv !== "production" && (
          <div className="flex items-center justify-between rounded-md border border-zinc-700 bg-zinc-900/50 px-4 py-3">
            <div>
              <div className="font-medium text-zinc-200">API Token (Basic Auth)</div>
              <div className="text-xs text-zinc-500">Shared credentials from server .env — single-user, simple</div>
            </div>
            <button
              onClick={async () => {
                const next = !apiTokenEnabled;
                setApiTokenEnabled(next);
                await fetch(`${API}/api/settings`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ auth_api_token_enabled: next }),
                });
              }}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${apiTokenEnabled ? "bg-blue-600" : "bg-zinc-700"}`}
              role="switch"
              aria-checked={apiTokenEnabled}
              aria-label="Toggle API Token authentication"
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${apiTokenEnabled ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
          )}

          {/* OAuth toggle */}
          <div className="flex items-center justify-between rounded-md border border-zinc-700 bg-zinc-900/50 px-4 py-3">
            <div>
              <div className="font-medium text-zinc-200">OAuth 2.0 (Login with Atlassian)</div>
              <div className="text-xs text-zinc-500">Per-user login — each user brings their own Atlassian account</div>
            </div>
            <button
              onClick={async () => {
                const next = !oauthEnabled;
                setOauthEnabled(next);
                await fetch(`${API}/api/settings`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ auth_oauth_enabled: next }),
                });
              }}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${oauthEnabled ? "bg-blue-600" : "bg-zinc-700"}`}
              role="switch"
              aria-checked={oauthEnabled}
              aria-label="Toggle OAuth authentication"
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${oauthEnabled ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs text-zinc-500">
          Priority: OAuth session → API Token fallback. Disabling both blocks all API access.
        </p>
      </section>

      {/* Jira Connection — hidden in production */}
      {appEnv !== "production" && (
      <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5 mb-6">
        <h2 className="text-lg font-semibold text-zinc-200 mb-4">Jira Connection (API Token)</h2>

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
            disabled={saving || (!jiraHost && !jiraEmail && !jiraToken && !clientId && !clientSecret)}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving..." : <><Icon name="save" className="mr-1.5 inline h-4 w-4 -mt-0.5" />Save Changes</>}
          </button>
        </div>
      </section>
      )}

      {/* OAuth 2.0 */}
      <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-zinc-200">OAuth 2.0 (3LO)</h2>
          {oauthConfigured
            ? <span className="rounded-full bg-green-900/40 border border-green-700 px-2.5 py-0.5 text-xs text-green-300">Configured</span>
            : <span className="rounded-full bg-zinc-800 border border-zinc-700 px-2.5 py-0.5 text-xs text-zinc-400">Not configured</span>
          }
        </div>
        <p className="text-sm text-zinc-400 mb-4">
          <strong>Not yet active</strong> — these credentials are stored for when OAuth login is implemented.
          Register an app at{" "}
          <a href="https://developer.atlassian.com/console/myapps/" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">
            developer.atlassian.com
          </a>{" "}
          → Permissions → enable <strong className="text-zinc-300">all</strong> required scopes below:
        </p>
        <details className="mb-3">
          <summary className="text-sm text-blue-400 cursor-pointer hover:underline">Show required scopes (Jira Platform + Jira Software)</summary>
          <div className="mt-2 rounded border border-zinc-700 bg-zinc-900 p-3 text-xs">
            <p className="font-semibold text-zinc-300 mb-1">Jira Platform API</p>
            <ul className="list-disc list-inside text-zinc-400 space-y-0.5 mb-2">
              <li><code className="bg-zinc-800 px-1 rounded">read:jira-work</code> — read issues, projects, boards</li>
              <li><code className="bg-zinc-800 px-1 rounded">write:jira-work</code> — create/edit issues, transitions</li>
              <li><code className="bg-zinc-800 px-1 rounded">manage:jira-project</code> — create/edit projects</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:jira-user</code> — read user profiles</li>
            </ul>
            <p className="font-semibold text-zinc-300 mb-1">Jira Software API (for boards, sprints, epics)</p>
            <ul className="list-disc list-inside text-zinc-400 space-y-0.5">
              <li><code className="bg-zinc-800 px-1 rounded">read:board-scope:jira-software</code> — view boards &amp; backlogs</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:sprint:jira-software</code> — view sprints</li>
              <li><code className="bg-zinc-800 px-1 rounded">write:sprint:jira-software</code> — manage sprints</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:issue:jira-software</code> — view issues on boards</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:epic:jira-software</code> — view epics</li>
            </ul>
          </div>
        </details>
        <p className="text-sm text-zinc-400 mb-4">
          After adding scopes, <strong className="text-zinc-300">logout and login again</strong> to refresh your token.
        </p>

        <div className="space-y-4">
          <div>
            <label htmlFor="settings-client-id" className="block text-sm font-medium text-zinc-300 mb-1">
              Client ID
            </label>
            <input
              id="settings-client-id"
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className={FIELD_CLASS}
              placeholder="Enter Client ID from Atlassian Developer Console"
            />
          </div>

          <div>
            <label htmlFor="settings-client-secret" className="block text-sm font-medium text-zinc-300 mb-1">
              Client Secret
            </label>
            <div className="flex gap-2">
              <input
                id="settings-client-secret"
                type={showClientSecret ? "text" : "password"}
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                className={`${FIELD_CLASS} flex-1`}
                placeholder={clientSecretMasked || "Enter Client Secret"}
              />
              <button
                onClick={() => setShowClientSecret(!showClientSecret)}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                title={showClientSecret ? "Hide" : "Show"}
              >
                {showClientSecret ? "🙈" : "👁"}
              </button>
            </div>
            {clientSecretMasked && <p className="mt-1 text-xs text-zinc-500">Current: {clientSecretMasked}</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1">Callback URL</label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={`${window.location.origin}/auth/callback`}
                className={`${FIELD_CLASS} bg-zinc-800 text-zinc-400 cursor-text`}
              />
              <button
                onClick={() => navigator.clipboard.writeText(`${window.location.origin}/auth/callback`)}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                title="Copy to clipboard"
              >
                📋
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-500">Add this URL to your Atlassian app's allowed callback URLs</p>
          </div>
        </div>

        {/* OAuth Save */}
        <div className="mt-5 flex gap-3">
          <button
            onClick={handleSave}
            disabled={saving || (!clientId && !clientSecret)}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving..." : "💾 Save OAuth"}
          </button>
        </div>
        {saveResult && (
          <div className={`mt-3 rounded-md px-4 py-3 text-sm ${saveResult.status === "updated" ? "bg-green-900/40 border border-green-700 text-green-300" : saveResult.status === "no_changes" ? "bg-zinc-800 border border-zinc-700 text-zinc-400" : "bg-red-900/40 border border-red-700 text-red-300"}`} role="alert">
            {saveResult.status === "updated" && `✅ Updated: ${saveResult.changed.join(", ")}`}
            {saveResult.status === "no_changes" && "No changes to save"}
            {saveResult.status === "error" && "❌ Failed to save"}
          </div>
        )}
      </section>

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
