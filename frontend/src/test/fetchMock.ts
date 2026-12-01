import { vi } from "vitest";
import { mockComments, mockIssueDetail, mockIssues, mockLabels, mockMembers, mockMyself, mockPriorities, mockProjects, mockSprints, mockWorklogs } from "./fixtures";

// Settings response that all fetch mocks must include (the app gates on `configured`).
export const MOCK_SETTINGS_RESPONSE = { jira_host: "https://test.atlassian.net", jira_email: "test@test.com", jira_api_token_masked: "••••1234", configured: true };

export function _handleSettingsUrl(urlStr: string): Response | null {
  if (urlStr.includes("/api/settings")) {
    return { ok: true, json: () => Promise.resolve(MOCK_SETTINGS_RESPONSE) } as Response;
  }
  return null;
}

export function setupFetchMock(overrides?: { issueDetail?: object; patchResponse?: object; transitionResponse?: object; createResponse?: object; createError?: boolean; bulkTransitions?: object; issueTypes?: string[] }) {
  const detail = overrides?.issueDetail || mockIssueDetail;
  const patchRes = overrides?.patchResponse || { status: "ok", key: "PROJ-1" };
  const transitionRes = overrides?.transitionResponse || { status: "ok", key: "PROJ-1" };
  const createRes = overrides?.createResponse || { id: "10004", key: "PROJ-4", self: "https://jira.example.com/rest/api/3/issue/10004" };
  const createErr = overrides?.createError || false;

  // Notification read state, kept "server side" for this mock.
  let readState = { before: Date.now() - 86_400_000, ids: [] as string[] };

  globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof url === "string" ? url : url.toString();
    const settingsResp = _handleSettingsUrl(urlStr);
    if (settingsResp) return Promise.resolve(settingsResp);
    if (urlStr.match(/\/api\/notifications\/read(-all)?$/)) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}"));
        readState = urlStr.endsWith("read-all")
          ? { ...readState, before: Math.max(readState.before, body.before) }
          : { ...readState, ids: [...body.ids.filter((i: string) => !readState.ids.includes(i)), ...readState.ids] };
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve(readState) } as Response);
    }
    if (urlStr.match(/\/api\/projects\/[A-Z]+\/members/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockMembers),
      } as Response);
    }
    if (urlStr.match(/\/api\/projects\/[A-Z]+\/issue-types/)) {
      const names = overrides?.issueTypes ?? ["Epic", "Story", "Task", "Bug", "Initiative"];
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(names.map((name, i) => ({ id: String(10000 + i), name, iconUrl: "" }))),
      } as Response);
    }
    if (urlStr.includes("/api/projects")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockProjects),
      } as Response);
    }
    if (urlStr.includes("/api/priorities")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockPriorities),
      } as Response);
    }
    if (urlStr.includes("/api/labels")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockLabels),
      } as Response);
    }
    // Create issue: POST /api/issues (no key suffix)
    if (urlStr.match(/\/api\/issues$/) && init?.method === "POST") {
      if (createErr) {
        return Promise.resolve({
          ok: false,
          status: 400,
          json: () => Promise.resolve({ detail: "Bad request" }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(createRes),
      } as Response);
    }
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+\/children/)) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ issues: [], truncated: false, progress: { new: 0, indeterminate: 0, done: 0 } }) } as Response);
    }
    if (urlStr.includes("/api/boards")) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ boards: [] }) } as Response);
    }
    if (urlStr.includes("/api/myself")) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(mockMyself) } as Response);
    }
    // Comments: GET/POST /api/issues/PROJ-1/comments, PUT/DELETE /api/issues/PROJ-1/comments/:id
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+\/comments/)) {
      const method = init?.method || "GET";
      const body = method === "GET" ? mockComments : method === "DELETE" ? { status: "ok" } : mockComments.comments[0];
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
    }
    // Worklogs: GET /api/issues/PROJ-1/worklog
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+\/worklog/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockWorklogs),
      } as Response);
    }
    // Bulk transitions: every selected issue gets the fixture detail's transitions.
    if (urlStr.includes("/api/issues/transitions?")) {
      const keys = new URL(urlStr, "http://localhost").searchParams.getAll("keys");
      const fixture = detail as { transitions: { id: string; toStatusId: string; toStatus: string; toCategory: string }[] };
      const body = overrides?.bulkTransitions ?? {
        targets: fixture.transitions.map((t) => ({
          statusId: t.toStatusId, name: t.toStatus, category: t.toCategory,
          transitions: Object.fromEntries(keys.map((k) => [k, t.id])),
        })),
        failed: [],
      };
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
    }
    // Issue detail: /api/issues/PROJ-1 (not /api/issues?...)
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+\/transition/) && init?.method === "POST") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(transitionRes),
      } as Response);
    }
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+$/) && init?.method === "PATCH") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(patchRes),
      } as Response);
    }
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+$/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(detail),
      } as Response);
    }
    if (urlStr.includes("/api/search/quick")) {
      const searchUrl = new URL(urlStr, "http://localhost");
      const q = (searchUrl.searchParams.get("q") || "").toLowerCase();
      const searchResults = mockIssues.issues
        .filter((i) => i.summary.toLowerCase().includes(q) || i.key.toLowerCase().includes(q))
        .map((i) => ({ id: i.id, key: i.key, summary: i.summary, status: i.status.name, project: "PROJ" }));
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ issues: searchResults, total: searchResults.length }),
      } as Response);
    }
    if (urlStr.includes("/api/sprints")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockSprints),
      } as Response);
    }
    if (urlStr.includes("/api/notifications")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ events: [], nextCursor: null, index: [] }),
      } as Response);
    }
    if (urlStr.includes("/api/issues")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockIssues),
      } as Response);
    }
    return Promise.resolve({
      ok: false,
      status: 404,
      json: () => Promise.resolve({}),
    } as Response);
  });
}
