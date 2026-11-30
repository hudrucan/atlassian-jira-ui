import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { _handleSettingsUrl } from "../../test/fetchMock";
import { mockIssues, mockPriorities, mockProjects } from "../../test/fixtures";
import { createWrapper, fetchCalls, fetchMock } from "../../test/utils";

describe("Feature: Dashboard landing page (13.4)", () => {
  describe("Scenario: Dashboard is accessible via Home tab", () => {
    it("Given the app loads, when clicking the Home tab, then the dashboard landing page is displayed", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));

      expect(await screen.findByTestId("dashboard-page")).toBeInTheDocument();
      expect(screen.getByText("Welcome to Taskara")).toBeInTheDocument();
    });
  });

  describe("Scenario: Dashboard shows quick action buttons", () => {
    it("Given the dashboard is loaded, then quick action buttons for Create Issue, Search, Board, and Confluence are shown", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));
      await screen.findByTestId("dashboard-page");

      expect(screen.getByTestId("quick-action-create")).toBeInTheDocument();
      expect(screen.getByTestId("quick-action-search")).toBeInTheDocument();
      expect(screen.getByTestId("quick-action-board")).toBeInTheDocument();
      expect(screen.getByTestId("quick-action-confluence")).toBeInTheDocument();
    });
  });

  describe("Scenario: Dashboard shows recent issues", () => {
    it("Given the API returns issues, then the dashboard displays recent issues", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));
      await screen.findByTestId("dashboard-page");

      expect(await screen.findByText("My recent issues")).toBeInTheDocument();
      // Only issues involving the current user, not the latest changes across the whole site.
      await waitFor(() => {
        const call = fetchCalls().find(([url]) => url.includes("/api/issues?") && new URL(url, "http://x").searchParams.get("max_results") === "5");
        expect(new URL(call![0], "http://x").searchParams.get("involving")).toBe("me");
      });
    });
  });

  describe("Scenario: Dashboard shows projects", () => {
    it("Given projects exist, then the dashboard displays project cards", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));
      await screen.findByTestId("dashboard-page");

      const dashboard = await screen.findByTestId("dashboard-page");
      const projectCards = within(dashboard).getAllByText("My Project");
      expect(projectCards.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Scenario: Dashboard quick action navigates to board view", () => {
    it("Given the dashboard is shown, when clicking Board View quick action, then board view is displayed", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));
      await screen.findByTestId("dashboard-page");

      await user.click(screen.getByTestId("quick-action-board"));

      const boardTab = screen.getByRole("tab", { name: /Board/ });
      expect(boardTab).toHaveAttribute("aria-selected", "true");
    });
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

  describe("Scenario: Dashboard shows empty sprints state with CTA", () => {
    it("Given no active sprints exist, when navigating to dashboard, then an empty sprints card is shown", async () => {
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/sprints")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ sprints: [] }) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ issues: [], total: 0 }) } as Response);
        }
        if (urlStr.includes("/api/priorities")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockPriorities) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));

      // Sprints are scoped to the selected project; with none selected the card asks for one.
      expect(await screen.findByTestId("empty-sprints-dashboard")).toHaveTextContent("Pick a project to see its active sprints.");
      expect(fetchCalls().some(([url]) => url.includes("/api/sprints"))).toBe(false);
    });

    it("Given a selected project, then only its sprints are requested and long-overdue ones are hidden", async () => {
      localStorage.setItem("jira-ui-project", JSON.stringify("PROJ"));
      localStorage.setItem("jira-ui-view", JSON.stringify("dashboard"));
      const day = 86_400_000;
      const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * day).toISOString();
      const inner = globalThis.fetch;
      globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
        const u = typeof url === "string" ? url : url.toString();
        if (u.includes("/api/sprints")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ sprints: [
            { id: 1, name: "Current sprint", state: "active", startDate: iso(-5), endDate: iso(5), goal: "", boardId: 1, boardName: "B" },
            { id: 2, name: "Just overdue", state: "active", startDate: iso(-16), endDate: iso(-2), goal: "", boardId: 1, boardName: "B" },
            { id: 3, name: "Zombie sprint", state: "active", startDate: iso(-400), endDate: iso(-380), goal: "", boardId: 1, boardName: "B" },
          ] }) } as Response);
        }
        return inner(url, init);
      }) as typeof fetch;

      render(<App />, { wrapper: createWrapper() });

      expect(await screen.findByText("Current sprint")).toBeInTheDocument();
      expect(screen.getByText("Just overdue")).toBeInTheDocument();
      expect(screen.getByText("Overdue")).toBeInTheDocument();
      expect(screen.queryByText("Zombie sprint")).not.toBeInTheDocument();
      const call = fetchCalls().find(([url]) => url.includes("/api/sprints"));
      expect(new URL(call![0], "http://x").searchParams.get("project")).toBe("PROJ");
    });
  });

  describe("Scenario: Dashboard shows empty issues state with CTA", () => {
    it("Given no issues exist, when navigating to dashboard, then an empty issues card with create button is shown", async () => {
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/sprints")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ sprints: [] }) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ issues: [], total: 0 }) } as Response);
        }
        if (urlStr.includes("/api/priorities")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockPriorities) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));

      expect(await screen.findByTestId("empty-issues-dashboard")).toBeInTheDocument();
      expect(screen.getByText("Create your first issue")).toBeInTheDocument();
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
      for (const title of ["Board", "List", "Issue panel", "Home", "Confluence", "Notifications & navigation"]) {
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
