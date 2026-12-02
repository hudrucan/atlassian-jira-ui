import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { AGENT_RUNS_KEY } from "../../lib/preferences";
import { _handleSettingsUrl } from "../../test/fetchMock";
import { mockIssueDetail, mockIssues, mockPriorities, mockProjects } from "../../test/fixtures";
import { createWrapper, fetchCalls, fetchMock } from "../../test/utils";

/** Issues assigned to me: two in progress (different steps), two to do, one done this week. */
function myIssues() {
  const issue = (key: string, status: string, category: string, priority: string, updatedHoursAgo: number, type = "Story") => ({
    id: key, key, summary: `Summary of ${key}`, status: { name: status, category }, priority: { name: priority, iconUrl: "" },
    assignee: { accountId: "me", displayName: "Me", avatarUrl: "" }, type: { id: "1", name: type, iconUrl: "" },
    updated: new Date(Date.now() - updatedHoursAgo * 3_600_000).toISOString(),
    dueDate: null as string | null,
    statusChangedAt: null as string | null,
  });
  return [
    issue("BAH-1", "Ready for sign-off", "indeterminate", "Medium", 1),
    issue("BAH-2", "In Progress", "indeterminate", "High", 5),
    issue("BAH-3", "To Do", "new", "Low", 2),
    issue("BAH-4", "To Do", "new", "Highest", 30, "Bug"),
    issue("BAH-5", "Public release", "done", "Medium", 20),
  ];
}

function mockMyWork(issues = myIssues(), { activity = {} as Record<string, object>, feed = [] as object[] } = {}) {
  const base = fetchMock().getMockImplementation()!;
  globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const json = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
    if (u.includes("/api/issues?") && u.includes("done_days=")) return json({ issues, nextPageToken: null });
    if (u.includes("/api/issues/activity?")) return json(activity);
    const detail = u.match(/\/api\/issues\/(BAH-\d+)$/);
    if (detail) return json({ ...mockIssueDetail, id: detail[1], key: detail[1] });
    if (/\/api\/notifications\?/.test(u)) return json({ events: feed, nextCursor: null });
    return base(url, init);
  });
}

async function openHome() {
  localStorage.setItem("jira-ui-view", JSON.stringify("dashboard"));
  render(<App />, { wrapper: createWrapper() });
  return screen.findByTestId("dashboard-page");
}

describe("Feature: Home is my work", () => {
  it("Given issues assigned to me, then Home asks Jira once for my open work plus the last two weeks of finished work", async () => {
    mockMyWork();
    await openHome();
    await screen.findByTestId("my-work-in-progress");
    const calls = fetchCalls().map(([u]) => String(u)).filter((u) => u.includes("done_days="));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("assignee=me");
    expect(calls[0]).toContain("done_days=14"); // this week shown, last week for the comparison
    expect(calls[0]).toContain("updated_days=90"); // stale work stays off Home
    expect(calls[0]).not.toContain("project=");
  });

  it("Given how long work has sat and its due dates, then the overview shows the flow, what's stuck, waiting and due, and done vs last week", async () => {
    const user = userEvent.setup();
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const isoDay = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString("en-CA"); };
    const issues = myIssues();
    issues[1].dueDate = isoDay(-1); // BAH-2 (In Progress): overdue
    issues[4].statusChangedAt = ago(0); // BAH-5 done today
    const lastWeek = { ...issues[4], id: "BAH-6", key: "BAH-6", statusChangedAt: ago(10) }; // done last week
    mockMyWork([...issues, lastWeek], { activity: {
      "BAH-1": { since: ago(4), people: [] }, // Sign-off 4d → waiting on others
      "BAH-2": { since: ago(9), people: [] }, // Doing 9d → stuck with you
    } });
    await openHome();

    const stuck = await screen.findByTestId("card-stuck");
    await waitFor(() => expect(stuck).toHaveTextContent("BAH-2"));
    const flow = screen.getByTestId("flow");
    expect(within(flow).getByTestId("flow-doing")).toHaveAttribute("aria-label", expect.stringMatching(/^Doing: 1 \(50%\), oldest 9 days$/));
    expect(within(flow).getByTestId("step-doing")).toHaveTextContent("oldest 9d");
    expect(stuck).toHaveTextContent("Doing 9d");
    expect(screen.getByTestId("card-waiting")).toHaveTextContent("Sign-off 4d");
    expect(screen.getByTestId("card-due")).toHaveTextContent("overdue 1d");
    // last week's done work only feeds the comparison
    expect(screen.getByTestId("card-done")).toHaveTextContent("Same as last week");
    expect(screen.getByTestId("step-done")).toHaveTextContent("Done this week1");

    await user.click(within(stuck).getByRole("button", { name: /BAH-2/ }));
    expect(await screen.findByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument();
  });

  it("Given work in different steps, then In progress lists the earlier step first and To do the most urgent first", async () => {
    mockMyWork();
    await openHome();
    const inProgress = await screen.findByTestId("my-work-in-progress");
    const groups = within(inProgress).getAllByTestId("my-work-group");
    expect(groups.map((g) => within(g).getAllByTestId("my-work-issue")[0].textContent)).toEqual([
      expect.stringContaining("BAH-2"), // In Progress before Ready for sign-off
      expect.stringContaining("BAH-1"),
    ]);
    const toDo = screen.getByTestId("my-work-to-do");
    expect(within(toDo).getAllByTestId("my-work-issue").map((r) => r.textContent)).toEqual([
      expect.stringContaining("BAH-4"), // Highest before Low
      expect.stringContaining("BAH-3"),
    ]);
    expect(screen.getByTestId("my-work-summary")).toHaveTextContent("2 in progress · 2 to do · 1 done this week");
  });

  it("Given a status with many issues, then the first five show and the rest wait behind +N more", async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...myIssues()[0], id: `R${i}`, key: `AUT-${100 + i}` }));
    mockMyWork(many);
    const user = userEvent.setup();
    await openHome();
    const group = (await within(await screen.findByTestId("my-work-in-progress")).findAllByTestId("my-work-group"))[0];
    expect(within(group).getAllByTestId("my-work-issue")).toHaveLength(5);
    await user.click(within(group).getByRole("button", { name: "+3 more" }));
    expect(within(group).getAllByTestId("my-work-issue")).toHaveLength(8);
  });

  it("Given finished work this week, then it stays folded until asked for", async () => {
    mockMyWork();
    const user = userEvent.setup();
    await openHome();
    const done = await screen.findByTestId("my-work-done");
    expect(within(done).queryByText("BAH-5")).not.toBeInTheDocument();
    await user.click(within(done).getByRole("button", { name: "Show 1 finished" }));
    expect(within(done).getByText("BAH-5")).toBeInTheDocument();
  });

  it("Given an issue on Home, when clicked, then it opens in the issue panel", async () => {
    mockMyWork();
    const user = userEvent.setup();
    await openHome();
    const rows = await within(await screen.findByTestId("my-work-in-progress")).findAllByTestId("my-work-issue");
    await user.click(rows[0]);
    await waitFor(() => expect(window.location.search).toContain("issue=BAH-2"));
  });

  it("Given my work, then the step cards count it and picking one focuses the lists on that step", async () => {
    mockMyWork();
    const user = userEvent.setup();
    await openHome();
    const doing = await screen.findByTestId("step-doing");
    expect(doing).toHaveTextContent("Doing1");
    expect(screen.getByTestId("step-signoff")).toHaveTextContent("Sign-off1");
    expect(screen.getByTestId("step-todo")).toHaveTextContent("To do2");
    expect(screen.getByTestId("step-done")).toHaveTextContent(/Done this week\s*1$/);

    await user.click(screen.getByTestId("step-signoff"));
    const rows = within(screen.getByTestId("my-work-in-progress")).getAllByTestId("my-work-issue");
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("BAH-1")]);
    expect(screen.queryByTestId("my-work-to-do")).not.toBeInTheDocument();
    expect(screen.getByTestId("my-work-lists").className).not.toContain("lg:grid-cols-2"); // one side only: full width

    await user.click(screen.getByTestId("step-signoff")); // again: all steps
    expect(screen.getByTestId("my-work-to-do")).toBeInTheDocument();
    expect(screen.getByTestId("my-work-lists").className).toContain("lg:grid-cols-2");
  });

  it("Given unread direct notifications, then Needs you lists them and opens one on click", async () => {
    mockMyWork();
    const base = fetchMock().getMockImplementation()!;
    const mention = {
      id: "c:9:1", type: "mention", direct: true, epochMs: Date.now() - 3_600_000, timestamp: new Date().toISOString(),
      actor: { accountId: "q", displayName: "Riley Chen", avatarUrl: "" },
      issue: { key: "BAH-91", summary: "Chat: disable screenshots", type: "Story", status: "In Review", statusCategory: "indeterminate" },
      commentId: "1",
    };
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) =>
      /\/api\/notifications\?/.test(String(url))
        ? Promise.resolve({ ok: true, json: () => Promise.resolve({ events: [mention], nextCursor: null }) } as Response)
        : base(url, init));
    const user = userEvent.setup();
    await openHome();

    const item = await within(await screen.findByTestId("needs-you")).findByTestId("needs-you-item");
    expect(item).toHaveTextContent("Riley Chen mentioned you");
    expect(item).toHaveTextContent("BAH-91");
    await user.click(item);
    await waitFor(() => expect(window.location.search).toContain("issue=BAH-91"));
  });

  it("Given due dates, activity and agent-run comments (agent runs on), then rows show them, with one activity call for all rows", async () => {
    localStorage.setItem(AGENT_RUNS_KEY, "true");
    const issues = myIssues();
    const isoDay = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString("en-CA"); };
    issues[1].dueDate = isoDay(-2); // BAH-2: overdue
    issues[0].dueDate = isoDay(1);  // BAH-1: due tomorrow
    const agentRun = {
      id: "c:1:9", type: "comment", direct: true, epochMs: Date.now() - 3_600_000, timestamp: new Date().toISOString(),
      actor: { accountId: "bot", displayName: "Automation Bot", avatarUrl: "" },
      issue: { key: "BAH-1", summary: "x", type: "Story", status: "", statusCategory: "" },
      excerpt: "QA passed All required tests passed on run 501.",
    };
    const person = (n: string) => ({ accountId: n, displayName: `${n} Person`, avatarUrl: "" });
    mockMyWork(issues, {
      activity: { "BAH-2": { since: new Date(Date.now() - 9 * 86_400_000).toISOString(), people: ["Ann", "Ben", "Cat", "Dan", "Eve", "Fay"].map(person) } },
      feed: [agentRun],
    });
    await openHome();

    const row = async (key: string) => (await screen.findAllByTestId("my-work-issue")).find((r) => r.textContent!.includes(key))!;
    expect(within(await row("BAH-2")).getByTestId("due-chip")).toHaveTextContent("Overdue 2d");
    expect(within(await row("BAH-1")).getByTestId("due-chip")).toHaveTextContent("Due in 1d");
    await waitFor(async () => expect(within(await row("BAH-2")).getByTestId("since-chip")).toHaveTextContent("9d in status"));
    await waitFor(async () => expect(within(await row("BAH-1")).getByTestId("agent-run-chip")).toHaveTextContent("QA passed"));

    const stack = within(await row("BAH-2")).getByTestId("people-stack");
    expect(stack).toHaveTextContent("+2"); // four avatars, then +2
    expect(stack).toHaveAttribute("aria-label", expect.stringContaining("Ann Person"));

    const calls = fetchCalls().map(([u]) => String(u)).filter((u) => u.includes("/api/issues/activity?"));
    expect(calls).toHaveLength(1); // one call for every row
    expect(new URL(calls[0], "http://x").searchParams.getAll("ids")).toEqual(["BAH-1", "BAH-2", "BAH-3", "BAH-4", "BAH-5"]);
  });

  it("Given Home loaded activity, when an issue opens from it, then the panel reuses it (no second activity call)", async () => {
    const person = { accountId: "q", displayName: "Riley Chen", avatarUrl: "" };
    mockMyWork(myIssues(), { activity: { "BAH-2": { since: new Date(Date.now() - 4 * 86_400_000).toISOString(), people: [person] } } });
    const user = userEvent.setup();
    await openHome();
    const row = (await screen.findAllByTestId("my-work-issue")).find((r) => r.textContent!.includes("BAH-2"))!;
    await waitFor(() => expect(within(row).getByTestId("people-stack")).toBeInTheDocument());
    await user.click(row);
    await waitFor(() => expect(window.location.search).toContain("issue=BAH-2"));
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchCalls().filter(([u]) => String(u).includes("/api/issues/activity?"))).toHaveLength(1);
  });

  it("Given nothing is assigned to me, then Home says so (no Jira-style project or sprint widgets)", async () => {
    mockMyWork([]);
    await openHome();
    expect(await screen.findByTestId("my-work-empty")).toHaveTextContent("Nothing is assigned to you right now.");
    expect(screen.queryByTestId("dashboard-projects")).not.toBeInTheDocument();
    expect(screen.queryByText(/Active sprints/)).not.toBeInTheDocument();
  });
});

describe("Feature: Empty states (13.5)", () => {
  describe("Scenario: Home lists recent Confluence pages", () => {
    it("Given recently viewed pages, then Home shows the last five and opens one in the Confluence reader", async () => {
      const base = fetchMock().getMockImplementation()!;
      const pages = Array.from({ length: 7 }, (_, i) => ({
        id: String(100 + i), title: `Page ${i + 1}`, space: { key: "ENG", name: "Engineering" },
        excerpt: "", lastModified: "2026-11-29T10:00:00.000Z", url: null,
      }));
      globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
        const u = typeof url === "string" ? url : url.toString();
        const json = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
        if (u.includes("/api/confluence/recent")) return json({ results: pages, nextStart: null });
        if (u.includes("/api/confluence/pages/100/comments")) return json({ footer: [], inline: [] });
        if (u.includes("/api/confluence/pages/100")) {
          return json({ id: "100", title: "Page 1", space: { key: "ENG", name: "Engineering" }, createdAt: null, version: { number: 1, createdAt: null, author: null }, url: null, adf: null, attachments: [] });
        }
        return base(url, init);
      });
      localStorage.setItem("jira-ui-view", JSON.stringify("dashboard"));
      render(<App />, { wrapper: createWrapper() });

      const section = await screen.findByTestId("home-confluence");
      const items = await within(section).findAllByTestId("home-confluence-page");
      expect(items).toHaveLength(5);
      expect(items[0]).toHaveTextContent("Page 1");
      expect(fetchCalls().some(([u]) => u.includes("/api/confluence/recent?limit=5"))).toBe(true);

      await userEvent.setup().click(items[0]);
      expect(await screen.findByTestId("confluence-page")).toHaveTextContent("Page 1");
      expect(window.location.pathname + window.location.search).toBe("/confluence?page=100");
    });
  });

  // ── About / Features Page (14.1–14.4) ──

  describe("Scenario: About page is accessible from sidebar", () => {
    it("Given the app is loaded, when user opens sidebar and clicks About, then the About page is displayed", async () => {
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockIssues) } as Response);
        }
        if (urlStr.includes("/api/priorities")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockPriorities) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      // Open sidebar
      await user.click(screen.getByRole("button", { name: /Toggle sidebar/ }));
      // Click About link
      await user.click(await screen.findByText("About"));

      expect(await screen.findByTestId("about-page")).toBeInTheDocument();
    });
  });

  describe("Scenario: About page summarises the feature areas", () => {
    it("Given the About page is displayed, then the six feature areas are listed without upstream version badges", async () => {
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockIssues) } as Response);
        }
        if (urlStr.includes("/api/priorities")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockPriorities) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: /Toggle sidebar/ }));
      await user.click(await screen.findByText("About"));

      await screen.findByTestId("about-page");

      const featureCards = screen.getAllByTestId("feature-card");
      expect(featureCards).toHaveLength(6);
      for (const title of ["Board", "List", "Issue panel", "My work", "Confluence", "Notifications & navigation"]) {
        expect(featureCards.some((c) => c.querySelector("h4")?.textContent === title)).toBe(true);
      }
      expect(screen.queryByText(/^v1\.\d+\.\d+$/)).not.toBeInTheDocument();
    });
  });

  describe("Scenario: About page shows app version and links", () => {
    it("Given the About page is displayed, then the current version, GitHub link, and upstream link are shown", async () => {
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockIssues) } as Response);
        }
        if (urlStr.includes("/api/priorities")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockPriorities) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: /Toggle sidebar/ }));
      await user.click(await screen.findByText("About"));

      await screen.findByTestId("about-page");

      // Version (shows v{APP_VERSION})
      const versionEl = screen.getByTestId("about-version");
      expect(versionEl).toBeInTheDocument();
      expect(versionEl.textContent).toMatch(/^v/);

      // GitHub link
      const githubLink = screen.getByTestId("about-github-link");
      expect(githubLink).toBeInTheDocument();
      expect(githubLink).toHaveAttribute("href", "https://github.com/hudrucan/atlassian-jira-ui");
      expect(githubLink).toHaveAttribute("target", "_blank");

      // Upstream link
      const upstreamLink = screen.getByTestId("about-upstream-link");
      expect(upstreamLink).toBeInTheDocument();
      expect(upstreamLink).toHaveAttribute("href", "https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui");
    });
  });

  describe("Scenario: About page describes this install", () => {
    it("Given the About page is displayed, then the Jira site, auth mode, logs and stack are shown", async () => {
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockIssues) } as Response);
        }
        if (urlStr.includes("/api/priorities")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockPriorities) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: /Toggle sidebar/ }));
      await user.click(await screen.findByText("About"));

      await screen.findByTestId("about-page");

      const local = screen.getByTestId("about-local");
      expect(local).toHaveTextContent("https://test.atlassian.net");
      expect(local).toHaveTextContent(/API token/);
      expect(local).toHaveTextContent("~/Library/Logs/taskara.log");
      expect(screen.getByTestId("about-stack")).toHaveTextContent(/React 19.*FastAPI/);
    });
  });

  describe("Scenario: About page shows in breadcrumbs", () => {
    it("Given the About page is active, then breadcrumbs show Home / About", async () => {
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockIssues) } as Response);
        }
        if (urlStr.includes("/api/priorities")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockPriorities) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: /Toggle sidebar/ }));
      await user.click(await screen.findByText("About"));

      await screen.findByTestId("about-page");

      // Check breadcrumbs
      const breadcrumb = screen.getByRole("navigation", { name: /Breadcrumb/ });
      expect(within(breadcrumb).getByText(/Home/)).toBeInTheDocument();
      expect(within(breadcrumb).getByText("About")).toBeInTheDocument();
    });
  });
});
