import { vi } from "vitest";
import { mockBurndown, mockComments, mockIssueDetail, mockIssues, mockLabels, mockMembers, mockMyself, mockPriorities, mockProjects, mockSprintIssues, mockSprints, mockVelocity, mockWorklogs } from "./fixtures";

// Auth/settings responses that all fetch mocks must include
export const MOCK_SETTINGS_RESPONSE = { jira_host: "https://test.atlassian.net", auth_api_token_enabled: true, auth_oauth_enabled: false, atlassian_client_id: "", atlassian_client_secret_masked: "", oauth_configured: false, jira_api_token_masked: "••••1234", jira_email: "test@test.com" };

export const MOCK_AUTH_ME_RESPONSE = { authenticated: false };

export function _handleAuthUrls(urlStr: string): Response | null {
  if (urlStr.includes("/api/settings")) {
    return { ok: true, json: () => Promise.resolve(MOCK_SETTINGS_RESPONSE) } as Response;
  }
  if (urlStr.includes("/auth/me")) {
    return { ok: true, json: () => Promise.resolve(MOCK_AUTH_ME_RESPONSE) } as Response;
  }
  return null;
}

export function setupFetchMock(overrides?: { issueDetail?: object; patchResponse?: object; transitionResponse?: object; createResponse?: object; createError?: boolean }) {
  const detail = overrides?.issueDetail || mockIssueDetail;
  const patchRes = overrides?.patchResponse || { status: "ok", key: "PROJ-1" };
  const transitionRes = overrides?.transitionResponse || { status: "ok", key: "PROJ-1" };
  const createRes = overrides?.createResponse || { id: "10004", key: "PROJ-4", self: "https://jira.example.com/rest/api/3/issue/10004" };
  const createErr = overrides?.createError || false;

  globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof url === "string" ? url : url.toString();
    const authResp = _handleAuthUrls(urlStr);
    if (authResp) return Promise.resolve(authResp);
    if (urlStr.match(/\/api\/projects\/[A-Z]+\/members/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockMembers),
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
    // Worklogs: GET/POST /api/issues/PROJ-1/worklog
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+\/worklog/) && init?.method === "POST") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok", key: "PROJ-1", worklog: { id: "w3" } }),
      } as Response);
    }
    if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+\/worklog/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockWorklogs),
      } as Response);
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
    if (urlStr.match(/\/api\/sprints\/\d+\/burndown/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockBurndown),
      } as Response);
    }
    if (urlStr.match(/\/api\/sprints\/\d+\/velocity/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockVelocity),
      } as Response);
    }
    // Sprint CRUD: DELETE /api/sprints/:id/issues/:key
    if (urlStr.match(/\/api\/sprints\/\d+\/issues\/[A-Z]+-\d+/) && init?.method === "DELETE") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok", removed: "PROJ-1" }),
      } as Response);
    }
    // Sprint CRUD: POST /api/sprints/:id/issues (add issues)
    if (urlStr.match(/\/api\/sprints\/\d+\/issues/) && init?.method === "POST") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok", added: ["PROJ-5"] }),
      } as Response);
    }
    if (urlStr.match(/\/api\/sprints\/\d+\/issues/)) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockSprintIssues),
      } as Response);
    }
    // Sprint CRUD: POST /api/sprints/:id/start
    if (urlStr.match(/\/api\/sprints\/\d+\/start/) && init?.method === "POST") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok", sprint: { id: 100, name: "Sprint 42", state: "active" } }),
      } as Response);
    }
    // Sprint CRUD: POST /api/sprints/:id/complete
    if (urlStr.match(/\/api\/sprints\/\d+\/complete/) && init?.method === "POST") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok", sprint: { id: 100, name: "Sprint 42", state: "closed" } }),
      } as Response);
    }
    // Sprint CRUD: DELETE /api/sprints/:id
    if (urlStr.match(/\/api\/sprints\/\d+$/) && init?.method === "DELETE") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok" }),
      } as Response);
    }
    // Sprint CRUD: PATCH /api/sprints/:id
    if (urlStr.match(/\/api\/sprints\/\d+$/) && init?.method === "PATCH") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok", sprint: { id: 100, name: "Sprint 42 Updated", state: "active" } }),
      } as Response);
    }
    // Sprint CRUD: POST /api/sprints (create)
    if (urlStr.match(/\/api\/sprints$/) && init?.method === "POST") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: "ok", sprint: { id: 101, name: "Sprint 43", state: "future" } }),
      } as Response);
    }
    if (urlStr.includes("/api/sprints")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockSprints),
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
