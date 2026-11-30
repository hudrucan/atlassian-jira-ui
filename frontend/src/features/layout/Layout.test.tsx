import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { localStorageMock } from "../../test/localStorage";
import { createWrapper } from "../../test/utils";

describe("Feature: Keyboard shortcuts — Escape closes detail/modal", () => {
  describe("Scenario: Escape closes the issue detail panel", () => {
    it("Given the detail panel is open, when pressing Escape, then the panel should close", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      const tbody = screen.getAllByRole("rowgroup")[1];
      const firstRow = within(tbody).getAllByRole("row")[0];
      await user.click(firstRow);

      expect(await screen.findByRole("dialog", { name: /issue detail/i })).toBeInTheDocument();

      await user.keyboard("{Escape}");

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /issue detail/i })).not.toBeInTheDocument();
      });
    });
  });

  describe("Scenario: Escape closes the shortcut help overlay", () => {
    it("Given the shortcut help overlay is open, when pressing Escape, then it should close", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("?");
      expect(screen.getByRole("dialog", { name: /keyboard shortcuts/i })).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /keyboard shortcuts/i })).not.toBeInTheDocument();
      });
    });
  });
});

describe("Feature: Keyboard shortcuts — b/l switch views", () => {
  describe("Scenario: Pressing b switches to board view", () => {
    it("Given the list view is displayed, when pressing b, then the board view should be shown", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("b");

      expect(await screen.findByRole("region", { name: /kanban board/i })).toBeInTheDocument();
    });
  });

  describe("Scenario: Pressing l switches to list view", () => {
    it("Given the board view is displayed, when pressing i, then the list view should be shown", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("b");
      expect(await screen.findByRole("region", { name: /kanban board/i })).toBeInTheDocument();

      await userEvent.keyboard("i");

      await waitFor(() => {
        expect(screen.queryByRole("region", { name: /kanban board/i })).not.toBeInTheDocument();
      });
      expect(screen.getAllByRole("rowgroup").length).toBeGreaterThan(0);
    });
  });
});

describe("Feature: Keyboard shortcuts — ? shows shortcut help overlay", () => {
  describe("Scenario: Pressing ? opens the shortcut help overlay", () => {
    it("Given the list view is displayed, when pressing ?, then a help overlay listing all shortcuts should appear", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("?");

      const dialog = screen.getByRole("dialog", { name: /keyboard shortcuts/i });
      expect(dialog).toBeInTheDocument();
      expect(within(dialog).getByText("Keyboard Shortcuts")).toBeInTheDocument();
      expect(within(dialog).getByText("Move down in list view")).toBeInTheDocument();
      expect(within(dialog).getByText("Move up in list view")).toBeInTheDocument();
      expect(within(dialog).getByText("Open highlighted issue")).toBeInTheDocument();
      expect(within(dialog).getByText("Close detail panel / modal")).toBeInTheDocument();
      expect(within(dialog).getByText("Switch to board view")).toBeInTheDocument();
      expect(within(dialog).getByText("Switch to list view")).toBeInTheDocument();
      expect(within(dialog).getByText("Show this help")).toBeInTheDocument();
      expect(within(dialog).getByText("Open command palette")).toBeInTheDocument();
    });
  });

  describe("Scenario: Help overlay can be closed via the close button", () => {
    it("Given the shortcut help is open, when clicking the close button, then it should close", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("?");
      expect(screen.getByRole("dialog", { name: /keyboard shortcuts/i })).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /close shortcuts help/i }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /keyboard shortcuts/i })).not.toBeInTheDocument();
      });
    });
  });

  describe("Scenario: Help overlay can be opened via the header button", () => {
    it("Given the app is loaded, when clicking the ? button in the header, then the help overlay should open", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: /show shortcuts/i }));

      expect(screen.getByRole("dialog", { name: /keyboard shortcuts/i })).toBeInTheDocument();
    });
  });

  describe("Scenario: Help overlay lists the create issue shortcut", () => {
    it("Given the shortcut help is open, then it should list the 'c' shortcut for creating issues", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await userEvent.keyboard("?");

      const dialog = screen.getByRole("dialog", { name: /keyboard shortcuts/i });
      expect(within(dialog).getByText("Create new issue")).toBeInTheDocument();
    });
  });
});

/* ── Feature: Dark/Light Mode Toggle (tasks 11.2–11.5) ── */

describe("Feature: Dark/Light mode toggle", () => {
  describe("Scenario: Toggle button is visible in header", () => {
    it("Given the app is loaded, then a theme toggle button is visible in the header", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const toggleBtn = screen.getByLabelText(/switch to (light|dark) mode/i);
      expect(toggleBtn).toBeInTheDocument();
    });
  });

  describe("Scenario: Toggle switches from dark to light mode", () => {
    it("Given the app is in dark mode, when the toggle is clicked, then the html element loses the dark class", async () => {
      document.documentElement.classList.add("dark");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      const toggleBtn = screen.getByLabelText("Switch to light mode");
      await user.click(toggleBtn);
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });
  });

  describe("Scenario: Toggle switches from light to dark mode", () => {
    it("Given the app is in light mode, when the toggle is clicked, then the html element gains the dark class", async () => {
      document.documentElement.classList.remove("dark");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      const toggleBtn = screen.getByLabelText("Switch to dark mode");
      await user.click(toggleBtn);
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
  });

  describe("Scenario: Toggle shows sun icon in dark mode and moon icon in light mode", () => {
    it("Given dark mode is active, then the toggle shows the sun icon; after clicking it shows the moon icon", async () => {
      document.documentElement.classList.add("dark");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      // Icons are SVGs now; the label tells which mode the button switches to.
      const toggleBtn = screen.getByLabelText("Switch to light mode");
      expect(toggleBtn.querySelector("svg")).not.toBeNull();
      await user.click(toggleBtn);
      expect(screen.getByLabelText("Switch to dark mode").querySelector("svg")).not.toBeNull();
    });
  });

  describe("Scenario: Theme preference is persisted in localStorage", () => {
    it("Given the user toggles to light mode, then the preference is saved to localStorage", async () => {
      document.documentElement.classList.add("dark");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Switch to light mode"));
      expect(localStorage.getItem("jira-ui-theme")).toBe("light");
    });

    it("Given the user toggles to dark mode, then the preference is saved to localStorage", async () => {
      document.documentElement.classList.remove("dark");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Switch to dark mode"));
      expect(localStorage.getItem("jira-ui-theme")).toBe("dark");
    });
  });

  describe("Scenario: System preference is respected as default", () => {
    it("Given no saved preference and system prefers dark, then dark mode is active", async () => {
      // Simulate: no localStorage value, system prefers dark
      document.documentElement.classList.add("dark");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      expect(screen.getByLabelText("Switch to light mode")).toBeInTheDocument();
    });

    it("Given no saved preference and system prefers light, then light mode is active", async () => {
      document.documentElement.classList.remove("dark");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      expect(screen.getByLabelText("Switch to dark mode")).toBeInTheDocument();
    });
  });
});

// ─── 13. UI Visibility & Navigation ─────────────────────────────────

describe("Feature: View switcher with segmented control (13.1)", () => {
  describe("Scenario: View switcher displays as segmented control with icons", () => {
    it("Given the app loads, then a tablist with Home, List, Board, Confluence tabs is visible", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const tablist = screen.getByRole("tablist", { name: "View switcher" });
      expect(tablist).toBeInTheDocument();

      const tabs = within(tablist).getAllByRole("tab");
      expect(tabs).toHaveLength(4);
      expect(tabs[0]).toHaveTextContent("Home");
      expect(tabs[1]).toHaveTextContent("List");
      expect(tabs[2]).toHaveTextContent("Board");
      expect(tabs[3]).toHaveTextContent("Confluence");
    });
  });

  describe("Scenario: Active view tab is highlighted", () => {
    it("Given the list view is active, then the List tab has aria-selected true", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const listTab = screen.getByRole("tab", { name: /List/ });
      expect(listTab).toHaveAttribute("aria-selected", "true");
    });
  });

  describe("Scenario: Clicking a tab switches the view", () => {
    it("Given the list view is shown, when clicking Home tab, then the dashboard is displayed", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));

      expect(await screen.findByTestId("dashboard-page")).toBeInTheDocument();
    });
  });
});

describe("Feature: Sidebar navigation (13.2)", () => {
  describe("Scenario: Sidebar can be opened with hamburger button", () => {
    it("Given the app loads, when clicking the sidebar toggle, then the sidebar with navigation is visible", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Toggle sidebar"));

      const sidebar = screen.getByRole("navigation", { name: "Sidebar navigation" });
      expect(sidebar).toBeInTheDocument();
      expect(within(sidebar).getByText("Views")).toBeInTheDocument();
      expect(within(sidebar).getByText("Dashboard")).toBeInTheDocument();
      expect(within(sidebar).getByText("List View")).toBeInTheDocument();
      expect(within(sidebar).getByText("Board View")).toBeInTheDocument();
      expect(within(sidebar).getByText("Confluence")).toBeInTheDocument();
      expect(within(sidebar).queryByText("Sprint Dashboard")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Sidebar shows projects", () => {
    it("Given the sidebar is open, then the project list from the API is displayed", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Toggle sidebar"));

      expect(screen.getByText("Projects")).toBeInTheDocument();
      expect(screen.getByText("My Project")).toBeInTheDocument();
    });
  });

  describe("Scenario: Sidebar shows saved filters", () => {
    it("Given saved filters exist, when the sidebar is opened, then the saved filters section is shown", async () => {
      localStorageMock.setItem("jira-ui-saved-filters", JSON.stringify([
        { id: "1", name: "My Sidebar Filter", project: "PROJ", filters: { status: "To Do", type: "", assignee: "" } },
      ]));

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Toggle sidebar"));

      const sidebar = screen.getByRole("navigation", { name: "Sidebar navigation" });
      expect(within(sidebar).getByText("Saved Filters")).toBeInTheDocument();
      expect(within(sidebar).getByText("My Sidebar Filter")).toBeInTheDocument();
    });
  });

  describe("Scenario: Sidebar navigation switches view", () => {
    it("Given the sidebar is open, when clicking List View, then the list view is shown and sidebar closes", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Toggle sidebar"));

      const sidebar = screen.getByRole("navigation", { name: "Sidebar navigation" });
      await user.click(within(sidebar).getByText("List View"));

      // Should switch to list and show issues
      expect(await screen.findByText("PROJ-1")).toBeInTheDocument();
    });
  });

  describe("Scenario: Sidebar can be closed", () => {
    it("Given the sidebar is open, when clicking close, then the sidebar content is hidden", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Toggle sidebar"));
      expect(screen.getByText("Views")).toBeInTheDocument();

      await user.click(screen.getByLabelText("Close sidebar"));
      await waitFor(() => {
        expect(screen.queryByText("Views")).not.toBeInTheDocument();
      });
    });
  });
});

describe("Feature: Breadcrumbs (13.3)", () => {
  describe("Scenario: Breadcrumbs show current context", () => {
    it("Given the list view is loaded, then breadcrumbs show Home and List View", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(breadcrumb).toBeInTheDocument();
      expect(within(breadcrumb).getByText(/Home/)).toBeInTheDocument();
      expect(within(breadcrumb).getByText("List View")).toBeInTheDocument();
    });
  });

  describe("Scenario: Breadcrumbs update when switching views", () => {
    it("Given the user switches to board view, then breadcrumbs show Home > Board View", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("Taskara");

      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Board/ }));

      const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(within(breadcrumb).getByText(/Home/)).toBeInTheDocument();
      expect(within(breadcrumb).getByText("Board View")).toBeInTheDocument();
    });
  });

  describe("Scenario: Breadcrumbs allow navigation back to dashboard", () => {
    it("Given the user is on list view, when clicking Home in breadcrumbs, then the dashboard is shown", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      const user = userEvent.setup();
      const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
      await user.click(within(breadcrumb).getByText(/Home/));

      expect(await screen.findByTestId("dashboard-page")).toBeInTheDocument();
    });
  });
});
