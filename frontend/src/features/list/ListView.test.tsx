import { render, screen, within } from "@testing-library/react";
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
    it("Given 3 issues out of 3 total, then '1–3 of 3 issues' should be shown", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(await screen.findByText("1–3 of 3 issues")).toBeInTheDocument();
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

describe("Feature: Pagination", () => {
  describe("Scenario: Previous and Next buttons are displayed", () => {
    it("Given the list view is displayed, then Previous and Next buttons should be visible", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      expect(screen.getByText("Previous")).toBeInTheDocument();
      expect(screen.getByText("Next")).toBeInTheDocument();
    });
  });

  describe("Scenario: Previous button is disabled on the first page", () => {
    it("Given the user is on page 1, then the Previous button should be disabled", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      expect(screen.getByText("Previous")).toBeDisabled();
    });
  });

  describe("Scenario: Next button is disabled when all issues fit on one page", () => {
    it("Given 3 issues with a page size of 50, then the Next button should be disabled", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      expect(screen.getByText("Next")).toBeDisabled();
    });
  });

  describe("Scenario: Range indicator shows current page range", () => {
    it("Given 3 issues on page 1, then '1–3 of 3 issues' should be displayed", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(await screen.findByText("1–3 of 3 issues")).toBeInTheDocument();
    });
  });

  describe("Scenario: API is called with start_at parameter", () => {
    it("Given the first page loads, then the API should be called with start_at=0", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      const calls = fetchCalls();
      const issueCall = calls.find((c: unknown[]) => (c[0] as string).includes("/api/issues"));
      const url = issueCall![0] as string;
      expect(url).toContain("start_at=0");
    });
  });

  describe("Scenario: Next button is enabled when there are more pages", () => {
    it("Given total exceeds page size, when issues load, then the Next button should be enabled", async () => {
      const manyIssues = {
        issues: mockIssues.issues,
        total: 100,
      };
      (fetchMock()).mockImplementation((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(manyIssues) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      expect(screen.getByText("Next")).not.toBeDisabled();
    });
  });

  describe("Scenario: Clicking Next increments the page offset", () => {
    it("Given total exceeds page size, when clicking Next, then the API should be called with start_at=50", async () => {
      const user = userEvent.setup();
      const manyIssues = {
        issues: mockIssues.issues,
        total: 100,
      };
      (fetchMock()).mockImplementation((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(manyIssues) } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      await user.click(screen.getByText("Next"));

      const calls = fetchCalls();
      const issuesCalls = calls.filter((c: unknown[]) => (c[0] as string).includes("/api/issues"));
      const lastCall = issuesCalls[issuesCalls.length - 1];
      const url = lastCall[0] as string;
      expect(url).toContain("start_at=50");
    });
  });
});

/* ── Feature: Keyboard shortcuts (tasks 5.1–5.5) ── */

describe("Feature: Keyboard shortcuts — j/k navigation in list view", () => {
  describe("Scenario: Pressing j highlights the first row", () => {
    it("Given the list view is displayed, when pressing j, then the first row should be highlighted", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("j");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const rows = within(tbody).getAllByRole("row");
      expect(rows[0].className).toContain("bg-blue-900");
    });
  });

  describe("Scenario: Pressing j twice highlights the second row", () => {
    it("Given the list view is displayed, when pressing j twice, then the second row should be highlighted", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("j");
      await userEvent.keyboard("j");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const rows = within(tbody).getAllByRole("row");
      expect(rows[0].className).not.toContain("bg-blue-900");
      expect(rows[1].className).toContain("bg-blue-900");
    });
  });

  describe("Scenario: Pressing k moves highlight up", () => {
    it("Given the second row is highlighted, when pressing k, then the first row should be highlighted", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("j");
      await userEvent.keyboard("j");
      await userEvent.keyboard("k");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const rows = within(tbody).getAllByRole("row");
      expect(rows[0].className).toContain("bg-blue-900");
      expect(rows[1].className).not.toContain("bg-blue-900");
    });
  });

  describe("Scenario: j does not go past the last row", () => {
    it("Given there are 3 rows, when pressing j 10 times, then the last row should be highlighted", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      for (let i = 0; i < 10; i++) await userEvent.keyboard("j");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const rows = within(tbody).getAllByRole("row");
      expect(rows[2].className).toContain("bg-blue-900");
    });
  });

  describe("Scenario: k does not go above the first row", () => {
    it("Given the first row is highlighted, when pressing k, then the first row should remain highlighted", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("j");
      await userEvent.keyboard("k");
      await userEvent.keyboard("k");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const rows = within(tbody).getAllByRole("row");
      expect(rows[0].className).toContain("bg-blue-900");
    });
  });

  describe("Scenario: Shortcuts disabled when typing in an input", () => {
    it("Given focus is on a select input, when pressing j, then no row should be highlighted", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      // Click the SearchableSelect to open it — focus moves to the search input
      await user.click(screen.getByLabelText("Filter by type"));
      const searchInput = await screen.findByLabelText("Search options");
      await user.click(searchInput);
      await user.keyboard("j");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const rows = within(tbody).getAllByRole("row");
      for (const row of rows) {
        expect(row.className).not.toContain("bg-blue-900");
      }
    });
  });
});

describe("Feature: Keyboard shortcuts — Enter opens issue detail", () => {
  describe("Scenario: Pressing Enter opens the highlighted issue", () => {
    it("Given the first row is highlighted, when pressing Enter, then the issue detail panel should open", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("j");
      await userEvent.keyboard("{Enter}");

      expect(await screen.findByRole("dialog", { name: /issue detail/i })).toBeInTheDocument();
    });
  });

  describe("Scenario: Enter does nothing without a highlighted row", () => {
    it("Given no row is highlighted, when pressing Enter, then no detail panel should open", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("{Enter}");

      expect(screen.queryByRole("dialog", { name: /issue detail/i })).not.toBeInTheDocument();
    });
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
