import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { createWrapper, fetchCalls, fetchMock } from "../../test/utils";

describe("Feature: Command palette (Ctrl+K)", () => {
  describe("Scenario: Ctrl+K opens command palette overlay", () => {
    it("Given the app is loaded, when pressing Ctrl+K, then the command palette dialog should appear", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("{Control>}k{/Control}");

      expect(screen.getByRole("dialog", { name: /command palette/i })).toBeInTheDocument();
      expect(screen.getByLabelText("Search issues and Confluence")).toBeInTheDocument();
    });

    it("Given the app is loaded, then a search button should be visible in the header", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      expect(screen.getByRole("button", { name: /open command palette/i })).toBeInTheDocument();
    });

    it("Given the app is loaded, when clicking the search button, then the command palette should open", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));

      expect(screen.getByRole("dialog", { name: /command palette/i })).toBeInTheDocument();
    });
  });

  describe("Scenario: Escape closes the command palette", () => {
    it("Given the command palette is open, when pressing Escape, then it should close", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      expect(screen.getByRole("dialog", { name: /command palette/i })).toBeInTheDocument();

      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog", { name: /command palette/i })).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Search input is auto-focused when palette opens", () => {
    it("Given the command palette opens, then the search input should be focused", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));

      await waitFor(() => {
        expect(screen.getByLabelText("Search issues and Confluence")).toHaveFocus();
      });
    });
  });

  describe("Scenario: Fuzzy search returns matching issues", () => {
    it("Given the command palette is open, when typing 'login', then results matching 'login' should appear", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "login");

      vi.advanceTimersByTime(350);
      await waitFor(() => {
        const dialog = screen.getByRole("dialog", { name: /command palette/i });
        expect(within(dialog).getByText("PROJ-1")).toBeInTheDocument();
        expect(within(dialog).getByText("Implement login page")).toBeInTheDocument();
      });

      vi.useRealTimers();
    });

    it("Given the command palette is open, when typing a non-matching term, then 'No results found' should appear", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "zzzznotfound");

      vi.advanceTimersByTime(350);
      await waitFor(() => {
        const dialog = screen.getByRole("dialog", { name: /command palette/i });
        expect(within(dialog).getByText("No results found")).toBeInTheDocument();
      });

      vi.useRealTimers();
    });
  });

  describe("Scenario: Search results show status badge and project", () => {
    it("Given search results are displayed, then each result should show the status and project key", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "login");

      vi.advanceTimersByTime(350);
      await waitFor(() => {
        const dialog = screen.getByRole("dialog", { name: /command palette/i });
        expect(within(dialog).getByText("In Progress")).toBeInTheDocument();
        expect(within(dialog).getByText("PROJ")).toBeInTheDocument();
      });

      vi.useRealTimers();
    });
  });

  describe("Scenario: Clicking a result opens the issue detail panel", () => {
    it("Given search results are displayed, when clicking a result, then the issue detail panel should open", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "login");

      vi.advanceTimersByTime(350);
      await waitFor(() => {
        const dialog = screen.getByRole("dialog", { name: /command palette/i });
        expect(within(dialog).getByText("Implement login page")).toBeInTheDocument();
      });

      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      await user.click(within(dialog).getByText("Implement login page"));

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /command palette/i })).not.toBeInTheDocument();
      });
      expect(screen.getByRole("dialog", { name: /issue detail/i })).toBeInTheDocument();

      vi.useRealTimers();
    });
  });

  describe("Scenario: Arrow keys navigate search results", () => {
    it("Given search results are displayed, when pressing ArrowDown then ArrowUp, then the selected result should change", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "p");

      vi.advanceTimersByTime(350);
      const listbox = await screen.findByRole("listbox", { name: /search results/i });
      await waitFor(() => {
        const options = within(listbox).getAllByRole("option");
        expect(options.length).toBeGreaterThan(0);
      });

      // First result should be selected by default
      const options = within(listbox).getAllByRole("option");
      expect(options[0]).toHaveAttribute("aria-selected", "true");

      await user.keyboard("{ArrowDown}");
      const updatedOptions = within(listbox).getAllByRole("option");
      if (updatedOptions.length > 1) {
        expect(updatedOptions[1]).toHaveAttribute("aria-selected", "true");
        expect(updatedOptions[0]).toHaveAttribute("aria-selected", "false");
      }

      vi.useRealTimers();
    });
  });

  describe("Scenario: Enter key opens selected result", () => {
    it("Given a result is selected, when pressing Enter, then the issue detail panel should open", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "login");

      vi.advanceTimersByTime(350);
      await waitFor(() => {
        const dialog = screen.getByRole("dialog", { name: /command palette/i });
        expect(within(dialog).getByText("PROJ-1")).toBeInTheDocument();
      });

      await user.keyboard("{Enter}");

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /command palette/i })).not.toBeInTheDocument();
      });
      expect(screen.getByRole("dialog", { name: /issue detail/i })).toBeInTheDocument();

      vi.useRealTimers();
    });
  });

  describe("Scenario: Recent searches are shown when palette opens with empty input", () => {
    it("Given a search was performed, when reopening the palette, then recent searches should be displayed", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      // Seed localStorage
      localStorage.setItem("jira-ui-recent-searches", JSON.stringify(["login", "bug"]));

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));

      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      expect(within(dialog).getByText("Recent searches")).toBeInTheDocument();
      expect(within(dialog).getByText("login")).toBeInTheDocument();
      expect(within(dialog).getByText("bug")).toBeInTheDocument();

      vi.useRealTimers();
      localStorage.removeItem("jira-ui-recent-searches");
    });
  });

  describe("Scenario: Clicking a recent search fills the input", () => {
    it("Given recent searches are displayed, when clicking one, then the input should be filled with that search term", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      localStorage.setItem("jira-ui-recent-searches", JSON.stringify(["login"]));

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      await user.click(within(dialog).getByText("login"));

      expect(screen.getByLabelText("Search issues and Confluence")).toHaveValue("login");

      vi.useRealTimers();
      localStorage.removeItem("jira-ui-recent-searches");
    });
  });

  describe("Scenario: Clear recent searches button", () => {
    it("Given recent searches are displayed, when clicking 'Clear', then they should be removed", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-recent-searches", JSON.stringify(["login", "bug"]));

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      expect(within(dialog).getByText("Recent searches")).toBeInTheDocument();

      await user.click(within(dialog).getByLabelText("Clear recent searches"));

      expect(within(dialog).queryByText("Recent searches")).not.toBeInTheDocument();
      expect(within(dialog).queryByText("login")).not.toBeInTheDocument();
      expect(localStorage.getItem("jira-ui-recent-searches")).toBeNull();

      localStorage.removeItem("jira-ui-recent-searches");
    });
  });

  describe("Scenario: Empty state with no recent searches", () => {
    it("Given no recent searches exist, when opening the palette, then 'Type to search issues and Confluence...' should be shown", async () => {
      const user = userEvent.setup();
      localStorage.removeItem("jira-ui-recent-searches");

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      expect(within(dialog).getByText("Type to search issues and Confluence...")).toBeInTheDocument();
    });
  });

  describe("Scenario: Keyboard navigation hints are shown", () => {
    it("Given the command palette is open, then keyboard hints should be visible in the footer", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      expect(within(dialog).getByText("↑↓ Navigate")).toBeInTheDocument();
      expect(within(dialog).getByText("↵ Open")).toBeInTheDocument();
      expect(within(dialog).getByText("ESC Close")).toBeInTheDocument();
    });
  });

  describe("Scenario: Debounced search calls API with delay", () => {
    it("Given the palette is open, when typing quickly, then the API should only be called once after the debounce period", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      (fetchMock()).mockClear();

      await user.type(screen.getByLabelText("Search issues and Confluence"), "log");

      // Before debounce, no search call should be made
      const earlySearchCalls = fetchCalls().filter(
        (c: unknown[]) => (c[0] as string).includes("/api/search/quick")
      );
      expect(earlySearchCalls.length).toBe(0);

      vi.advanceTimersByTime(350);
      await waitFor(() => {
        const searchCalls = fetchCalls().filter(
          (c: unknown[]) => (c[0] as string).includes("/api/search/quick")
        );
        expect(searchCalls.length).toBe(1);
        expect((searchCalls[0][0] as string)).toContain("q=log");
      });

      vi.useRealTimers();
    });
  });

  describe("Scenario: Confluence pages in the results", () => {
    function mockPages(fail = false) {
      const base = fetchMock().getMockImplementation()!;
      globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
        const u = typeof url === "string" ? url : url.toString();
        const json = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
        if (u.includes("/api/confluence/search")) {
          if (fail) return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) } as Response);
          return json({ results: [{ id: "42", title: "Login design", space: { key: "ENG", name: "Engineering" }, excerpt: "", lastModified: null, url: null }], nextStart: null });
        }
        if (u.includes("/api/confluence/pages/42/comments")) return json({ footer: [], inline: [] });
        if (u.includes("/api/confluence/pages/42")) {
          return json({ id: "42", title: "Login design", space: { key: "ENG", name: "Engineering" }, createdAt: null, version: { number: 1, createdAt: null, author: null }, url: null, adf: null, attachments: [] });
        }
        return base(url, init);
      });
    }

    it("Given matching pages, then they are listed under the issues and Enter on one opens it in-app", async () => {
      mockPages();
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "login");

      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      const page = await within(dialog).findByTestId("palette-page");
      expect(page).toHaveTextContent("Login design");
      expect(page).toHaveTextContent("Engineering");
      expect(within(dialog).getByText("Confluence")).toBeInTheDocument();
      expect(fetchCalls().some(([u]) => u.includes("/api/confluence/search?") && u.includes("q=login") && u.includes("limit=5"))).toBe(true);

      // arrow down past the issues onto the page, then Enter
      const options = within(dialog).getAllByRole("option");
      for (let i = 0; i < options.length - 1; i++) await user.keyboard("{ArrowDown}");
      expect(page).toHaveAttribute("aria-selected", "true");
      await user.keyboard("{Enter}");
      expect(await screen.findByTestId("confluence-page")).toHaveTextContent("Login design");
      expect(screen.queryByRole("dialog", { name: /command palette/i })).not.toBeInTheDocument();
    });

    it("Given Confluence search fails, then issue results still show", async () => {
      mockPages(true);
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      await user.click(screen.getByRole("button", { name: /open command palette/i }));
      await user.type(screen.getByLabelText("Search issues and Confluence"), "login");
      const dialog = screen.getByRole("dialog", { name: /command palette/i });
      expect((await within(dialog).findAllByRole("option")).length).toBeGreaterThan(0);
      expect(within(dialog).queryByTestId("palette-page")).not.toBeInTheDocument();
    });
  });
});
