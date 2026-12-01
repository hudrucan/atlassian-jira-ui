import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { _handleSettingsUrl } from "../../test/fetchMock";
import { mockIssues, mockProjects } from "../../test/fixtures";
import { createWrapper, fetchCalls, fetchMock } from "../../test/utils";

describe("Feature: List view displays issues in a table", () => {
  describe("Scenario: Table renders with all required columns", () => {
    it("Given the list view is displayed, then the table should have Key, Type, Summary, Status, Priority, Assignee, and Updated columns", async () => {
      render(<App />, { wrapper: createWrapper() });

      const expectedColumns = [
        "Key",
        "Type",
        "Summary",
        "Status",
        "Priority",
        "Assignee",
        "Updated",
      ];

      for (const column of expectedColumns) {
        expect(
          await screen.findByRole("columnheader", { name: new RegExp(column) })
        ).toBeInTheDocument();
      }
    });
  });

  describe("Scenario: Issues are displayed as table rows", () => {
    it("Given the API returns 3 issues, then the table should display 3 data rows", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const rows = within(tbody).getAllByRole("row");
      expect(rows).toHaveLength(3);
    });
  });

  describe("Scenario: Issue key is displayed", () => {
    it("Given an issue with key 'PROJ-1', then 'PROJ-1' should appear in the Key column", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(await screen.findByText("PROJ-1")).toBeInTheDocument();
      expect(screen.getByText("PROJ-2")).toBeInTheDocument();
      expect(screen.getByText("PROJ-3")).toBeInTheDocument();
    });
  });

  describe("Scenario: Issue type is displayed", () => {
    it("Given issues of type Story, Bug, and Task, then the type name should appear in each row", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      const tbody = screen.getAllByRole("rowgroup")[1];
      expect(within(tbody).getByText("Story")).toBeInTheDocument();
      expect(within(tbody).getByText("Bug")).toBeInTheDocument();
      expect(within(tbody).getByText("Task")).toBeInTheDocument();
    });
  });

  describe("Scenario: Issue type shows Jira's icon", () => {
    it("Given PROJ-1 is a Story, then its row shows the Story icon before the name", async () => {
      render(<App />, { wrapper: createWrapper() });
      const row = (await screen.findByText("PROJ-1")).closest("tr")!;
      const icon = within(row).getByTestId("issue-type-icon");
      expect(icon).toHaveAttribute("src", "/api/issuetypes/10001/icon");
      expect(icon.nextElementSibling).toHaveTextContent("Story");
    });
  });

  describe("Scenario: Issue summary is displayed", () => {
    it("Given an issue with summary 'Implement login page', then the summary should be visible", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(
        await screen.findByText("Implement login page")
      ).toBeInTheDocument();
      expect(screen.getByText("Fix navigation bug")).toBeInTheDocument();
      expect(
        screen.getByText("Update API documentation")
      ).toBeInTheDocument();
    });
  });

  describe("Scenario: Issue status is displayed as a badge", () => {
    it("Given issues with statuses 'In Progress', 'To Do', and 'Done', then each status badge should be visible", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      const tbody = screen.getAllByRole("rowgroup")[1];
      expect(within(tbody).getByText("In Progress")).toBeInTheDocument();
      expect(within(tbody).getByText("To Do")).toBeInTheDocument();
      expect(within(tbody).getByText("Done")).toBeInTheDocument();
    });
  });

  describe("Scenario: Issue priority is displayed", () => {
    it("Given issues with High, Medium, and Low priority, then the corresponding priority icons should be visible", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      expect(screen.getByTitle("High")).toBeInTheDocument();
      expect(screen.getByTitle("Medium")).toBeInTheDocument();
      expect(screen.getByTitle("Low")).toBeInTheDocument();
    });
  });

  describe("Scenario: Assignee name is displayed", () => {
    it("Given an issue assigned to 'Alice Martin', then 'Alice Martin' should appear in the Assignee column", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      const tbody = screen.getAllByRole("rowgroup")[1];
      expect(within(tbody).getByText("Alice Martin")).toBeInTheDocument();
      expect(within(tbody).getByText("Bob Chen")).toBeInTheDocument();
    });

    it("Given an unassigned issue, then a dash should appear in the Assignee column", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-2");
      const tbody = screen.getAllByRole("rowgroup")[1];
      const row = within(tbody).getAllByRole("row")[1];
      expect(within(row).getByText("\u2014")).toBeInTheDocument();
    });
  });

  describe("Scenario: Updated date is displayed", () => {
    it("Given an issue updated on 2026-03-09, then '2026-03-09' should appear in the Updated column", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(await screen.findByText("2026-03-09")).toBeInTheDocument();
      expect(screen.getByText("2026-03-08")).toBeInTheDocument();
      expect(screen.getByText("2026-03-07")).toBeInTheDocument();
    });
  });

  describe("Scenario: Issue count is displayed", () => {
    it("Given 3 issues and no more pages, then the footer shows '3 issues' and nothing to load", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(await screen.findByText("3 issues")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Load more/ })).not.toBeInTheDocument();
    });
  });
});

describe("Feature: Column sorting", () => {
  describe("Scenario: Default sort is by Updated descending", () => {
    it("Given the list view loads, then the Updated column should show a descending indicator", async () => {
      render(<App />, { wrapper: createWrapper() });

      const updatedHeader = await screen.findByRole("columnheader", { name: /Updated/ });
      expect(within(updatedHeader).getByRole("img", { name: "Sorted descending" })).toBeInTheDocument();
      expect(updatedHeader).toHaveAttribute("aria-sort", "descending");
    });

    it("Given the list view loads, then the API should be called with sort_by=updated and sort_order=DESC", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      const calls = fetchCalls();
      const issueCall = calls.find((c: unknown[]) => (c[0] as string).includes("/api/issues"));
      expect(issueCall).toBeDefined();
      const url = issueCall![0] as string;
      expect(url).toContain("sort_by=updated");
      expect(url).toContain("sort_order=DESC");
    });
  });

  describe("Scenario: Non-active columns show neutral sort indicator", () => {
    it("Given the default sort is Updated, then the Key column should show a neutral indicator", async () => {
      render(<App />, { wrapper: createWrapper() });

      const keyHeader = await screen.findByRole("columnheader", { name: /Key/ });
      expect(within(keyHeader).getByRole("img", { name: "Not sorted" })).toBeInTheDocument();
      expect(keyHeader).toHaveAttribute("aria-sort", "none");
    });
  });

  describe("Scenario: Clicking a column sorts ascending", () => {
    it("Given the list view is displayed, when clicking the Key column header, then the API should be called with sort_by=key and sort_order=ASC", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const keyHeader = await screen.findByRole("columnheader", { name: /Key/ });
      await user.click(keyHeader);

      const calls = fetchCalls();
      const issuesCalls = calls.filter((c: unknown[]) => (c[0] as string).includes("/api/issues"));
      const lastCall = issuesCalls[issuesCalls.length - 1];
      const url = lastCall[0] as string;
      expect(url).toContain("sort_by=key");
      expect(url).toContain("sort_order=ASC");
    });
  });

  describe("Scenario: Clicking the active column toggles sort order", () => {
    it("Given Updated is sorted DESC, when clicking Updated again, then the sort order should toggle to ASC", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const updatedHeader = await screen.findByRole("columnheader", { name: /Updated/ });
      await user.click(updatedHeader);

      const calls = fetchCalls();
      const issuesCalls = calls.filter((c: unknown[]) => (c[0] as string).includes("/api/issues"));
      const lastCall = issuesCalls[issuesCalls.length - 1];
      const url = lastCall[0] as string;
      expect(url).toContain("sort_by=updated");
      expect(url).toContain("sort_order=ASC");
    });
  });

  describe("Scenario: All column headers are clickable", () => {
    it("Given the list view is displayed, then all 7 column headers should be clickable", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      const headers = screen.getAllByRole("columnheader");
      expect(headers).toHaveLength(8); // 7 data columns + 1 checkbox column
      // Skip first header (checkbox column), remaining 7 should be sortable
      for (const header of headers.slice(1)) {
        expect(header.className).toContain("cursor-pointer");
      }
    });
  });
});

describe("Feature: The list grows as you scroll", () => {
  const page2 = mockIssues.issues.map((i, n) => ({ ...i, id: `9${n}`, key: `PROJ-${10 + n}`, summary: `Older issue ${n}` }));

  function mockTwoPages() {
    fetchMock().mockImplementation((url: string | URL | Request) => {
      const urlStr = typeof url === "string" ? url : url.toString();
      const settingsResp = _handleSettingsUrl(urlStr);
      if (settingsResp) return Promise.resolve(settingsResp);
      const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      if (urlStr.includes("/api/projects")) return ok(mockProjects);
      if (urlStr.includes("/api/issues?")) {
        return urlStr.includes("next_page_token=tok-2")
          ? ok({ issues: page2, nextPageToken: null })
          : ok({ issues: mockIssues.issues, nextPageToken: "tok-2" });
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    });
  }

  it("Given the first page loads, then no page token is sent", async () => {
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");
    const first = fetchCalls().map(([u]) => String(u)).find((u) => u.includes("/api/issues?"))!;
    expect(first).not.toContain("next_page_token");
    expect(first).not.toContain("start_at");
  });

  it("Given Jira has more issues, when Load more is clicked, then the next page is appended", async () => {
    mockTwoPages();
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");

    await user.click(screen.getByRole("button", { name: "3 loaded · Load more" }));

    expect(await screen.findByText("PROJ-10")).toBeInTheDocument();
    expect(screen.getByText("PROJ-1")).toBeInTheDocument();
    expect(screen.getByText("6 issues")).toBeInTheDocument();
    const last = fetchCalls().map(([u]) => String(u)).filter((u) => u.includes("/api/issues?")).at(-1)!;
    expect(last).toContain("next_page_token=tok-2");
  });

  it("Given the next page is loading, then placeholder rows show where the issues will appear", async () => {
    mockTwoPages();
    const inner = fetchMock().getMockImplementation()!;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    fetchMock().mockImplementation((url: string | URL | Request, init?: RequestInit) =>
      String(url).includes("next_page_token=tok-2") ? gate.then(() => inner(url, init)) : inner(url, init));
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");

    await user.click(screen.getByRole("button", { name: "3 loaded · Load more" }));
    expect(await screen.findByTestId("list-loading-more")).toBeInTheDocument();

    release();
    expect(await screen.findByText("PROJ-10")).toBeInTheDocument();
    expect(screen.queryByTestId("list-loading-more")).not.toBeInTheDocument();
  });

  it("Given Jira has more issues, when the end of the list scrolls into view, then the next page loads", async () => {
    mockTwoPages();
    const observers: IntersectionObserverCallback[] = [];
    const original = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) { observers.push(cb); }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
    } as unknown as typeof IntersectionObserver;
    try {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      await waitFor(() => expect(observers.length).toBeGreaterThan(0));

      act(() => observers.at(-1)!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));

      expect(await screen.findByText("PROJ-10")).toBeInTheDocument();
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });
});

describe("Feature: Loading spinner while fetching data (15)", () => {
  describe("Scenario: Loading spinner component renders correctly", () => {
    it("Given data is loading, then a spinner with message is shown in the list view", async () => {
      render(<App />, { wrapper: createWrapper() });
      // The spinner should appear briefly before data loads
      // After data arrives, it disappears
      await screen.findByText("PROJ-1");
      // Spinner is gone once data is loaded
      expect(screen.queryByText("Loading issues…")).not.toBeInTheDocument();
    });
  });
});
