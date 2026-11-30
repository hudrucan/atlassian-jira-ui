import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { chooseOption, createWrapper, fetchCalls, selectSearchableOption } from "../../test/utils";

/* ── 7. Bulk Actions ── */

describe("Feature: Bulk actions on selected issues", () => {
  describe("Scenario: Checkbox selection on list view rows (7.1)", () => {
    it("Given the list view is displayed, then each row should have a checkbox for selection", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      expect(screen.getByLabelText("Select PROJ-1")).toBeInTheDocument();
      expect(screen.getByLabelText("Select PROJ-2")).toBeInTheDocument();
      expect(screen.getByLabelText("Select PROJ-3")).toBeInTheDocument();
    });

    it("Given a row checkbox is clicked, then the issue should be selected and the bulk action bar appears", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));

      expect(screen.getByLabelText("Select PROJ-1")).toBeChecked();
      expect(screen.getByRole("toolbar", { name: /bulk actions/i })).toBeInTheDocument();
      expect(screen.getByText("1 selected")).toBeInTheDocument();
    });

    it("Given multiple checkboxes are clicked, then the count reflects all selected issues", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));
      await user.click(screen.getByLabelText("Select PROJ-3"));

      expect(screen.getByText("2 selected")).toBeInTheDocument();
    });

    it("Given a selected checkbox is clicked again, then the issue is deselected", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));
      expect(screen.getByLabelText("Select PROJ-1")).toBeChecked();

      await user.click(screen.getByLabelText("Select PROJ-1"));
      expect(screen.getByLabelText("Select PROJ-1")).not.toBeChecked();
    });
  });

  describe("Scenario: Select all / deselect all (7.2)", () => {
    it("Given the header checkbox is clicked, then all visible issues should be selected", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select all issues"));

      expect(screen.getByLabelText("Select PROJ-1")).toBeChecked();
      expect(screen.getByLabelText("Select PROJ-2")).toBeChecked();
      expect(screen.getByLabelText("Select PROJ-3")).toBeChecked();
      expect(screen.getByText("3 selected")).toBeInTheDocument();
    });

    it("Given all issues are selected and header checkbox is clicked again, then all should be deselected", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select all issues"));
      expect(screen.getByText("3 selected")).toBeInTheDocument();

      await user.click(screen.getByLabelText("Select all issues"));
      expect(screen.getByLabelText("Select PROJ-1")).not.toBeChecked();
      expect(screen.getByLabelText("Select PROJ-2")).not.toBeChecked();
      expect(screen.queryByRole("toolbar", { name: /bulk actions/i })).not.toBeInTheDocument();
    });

    it("Given the deselect all button is clicked, then all issues are deselected and the bar disappears", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));
      await user.click(screen.getByLabelText("Select PROJ-2"));
      expect(screen.getByText("2 selected")).toBeInTheDocument();

      await user.click(screen.getByLabelText("Deselect all"));
      expect(screen.queryByRole("toolbar", { name: /bulk actions/i })).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Bulk transition (7.3)", () => {
    it("Given issues are selected and a transition is chosen, then transition API is called for each issue", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));
      await user.click(screen.getByLabelText("Select PROJ-2"));

      const transitionSelect = screen.getByLabelText("Bulk transition");
      await chooseOption(user, transitionSelect, "Done");

      await waitFor(() => {
        const calls = fetchCalls();
        const transitionCalls = calls.filter(
          ([url, init]: [string, RequestInit | undefined]) =>
            typeof url === "string" && url.includes("/transition") && init?.method === "POST",
        );
        expect(transitionCalls.length).toBe(2);
      });
    });

    it("Given bulk transition completes, then a success message is shown", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));

      const transitionSelect = screen.getByLabelText("Bulk transition");
      await chooseOption(user, transitionSelect, "Done");

      await waitFor(() => {
        expect(screen.getByText(/1\/1 succeeded/)).toBeInTheDocument();
      });
    });
  });

  describe("Scenario: Bulk assign (7.4)", () => {
    it("Given issues are selected and an assignee is chosen, then PATCH is called for each issue", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      // Select a project first to enable members via SearchableSelect
      const projectBtns = screen.getAllByText("All Projects");
      await user.click(projectBtns[0]);
      await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
      await user.click(screen.getByText(/PROJ — My Project/));

      await waitFor(() => screen.findByText("PROJ-1"));

      await user.click(screen.getByLabelText("Select PROJ-1"));
      await user.click(screen.getByLabelText("Select PROJ-2"));

      // Bulk assign is now SearchableSelect
      await selectSearchableOption(user, screen, "Bulk assign", "Alice Martin");

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCalls = calls.filter(
          ([url, init]: [string, RequestInit | undefined]) =>
            typeof url === "string" && url.match(/\/api\/issues\/PROJ-\d+$/) && init?.method === "PATCH",
        );
        expect(patchCalls.length).toBe(2);
        const body = JSON.parse(patchCalls[0][1]?.body as string);
        expect(body.assignee).toBe("abc123");
      });
    });
  });

  describe("Scenario: Bulk priority change (7.5)", () => {
    it("Given issues are selected and a priority is chosen, then PATCH is called for each issue with the priority", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));
      await user.click(screen.getByLabelText("Select PROJ-3"));

      const prioritySelect = screen.getByLabelText("Bulk priority");
      await chooseOption(user, prioritySelect, "Highest");

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCalls = calls.filter(
          ([url, init]: [string, RequestInit | undefined]) =>
            typeof url === "string" && url.match(/\/api\/issues\/PROJ-\d+$/) && init?.method === "PATCH",
        );
        expect(patchCalls.length).toBe(2);
        const body = JSON.parse(patchCalls[0][1]?.body as string);
        expect(body.priority).toBe("Highest");
      });
    });

    it("Given bulk priority change completes successfully, then a success result is shown", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));

      const prioritySelect = screen.getByLabelText("Bulk priority");
      await chooseOption(user, prioritySelect, "Low");

      await waitFor(() => {
        expect(screen.getByText(/1\/1 succeeded/)).toBeInTheDocument();
      });
    });
  });

  describe("Scenario: Bulk action bar visibility", () => {
    it("Given no issues are selected, then the bulk action bar is not visible", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      expect(screen.queryByRole("toolbar", { name: /bulk actions/i })).not.toBeInTheDocument();
    });

    it("Given the view switches to board, then the bulk action bar disappears", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));
      expect(screen.getByRole("toolbar", { name: /bulk actions/i })).toBeInTheDocument();

      await user.click(screen.getByRole("tab", { name: /board/i }));
      expect(screen.queryByRole("toolbar", { name: /bulk actions/i })).not.toBeInTheDocument();
    });
  });

  /* ── Saved Filters (8.1–8.4) ── */

  describe("Scenario: Save current filter combination (8.1)", () => {
    it("Given filters are active, when Save Filter is clicked and a name is entered, then the filter is saved", async () => {
      const user = userEvent.setup();
      vi.spyOn(window, "prompt").mockReturnValue("My Bug Filter");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      // Apply a filter via SearchableSelect
      await selectSearchableOption(user, screen, "Filter by type", "Bug");

      // Save Filter button should appear
      const saveBtn = screen.getByLabelText("Save current filter");
      await user.click(saveBtn);

      // Open saved filters dropdown
      await user.click(screen.getByLabelText("Saved filters"));
      expect(screen.getByText("My Bug Filter")).toBeInTheDocument();
    });

    it("Given no filters are active, then the Save Filter button is not shown", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      expect(screen.queryByLabelText("Save current filter")).not.toBeInTheDocument();
    });

    it("Given the prompt is cancelled, then no filter is saved", async () => {
      const user = userEvent.setup();
      vi.spyOn(window, "prompt").mockReturnValue(null);
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await selectSearchableOption(user, screen, "Filter by type", "Bug");

      await user.click(screen.getByLabelText("Save current filter"));

      await user.click(screen.getByLabelText("Saved filters"));
      expect(screen.getByText(/No saved filters yet/)).toBeInTheDocument();
    });
  });

  describe("Scenario: Quick-access filter dropdown (8.2)", () => {
    it("Given saved filters exist, when the dropdown is opened, then all saved filters are listed", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-saved-filters", JSON.stringify([
        { id: "1", name: "Bugs Only", project: "", filters: { status: "", type: "Bug", assignee: "" } },
        { id: "2", name: "Alice Tasks", project: "PROJ", filters: { status: "", type: "", assignee: "Alice Martin" } },
      ]));
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Saved filters"));
      expect(screen.getByText("Bugs Only")).toBeInTheDocument();
      expect(screen.getByText("Alice Tasks")).toBeInTheDocument();
    });

    it("Given a saved filter is clicked, then the filters are applied", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-saved-filters", JSON.stringify([
        { id: "1", name: "Bugs Only", project: "", filters: { status: "", type: "Bug", assignee: "" } },
      ]));
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Saved filters"));
      await user.click(screen.getByLabelText("Apply filter Bugs Only"));

      expect(screen.getByLabelText("Filter by type")).toHaveTextContent("Bug");
    });

    it("Given no saved filters exist, then the dropdown shows an empty message", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Saved filters"));
      expect(screen.getByText(/No saved filters yet/)).toBeInTheDocument();
    });
  });

  describe("Scenario: Edit and delete saved filters (8.3)", () => {
    it("Given a saved filter exists, when edit is clicked and a new name is submitted, then the filter is renamed", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-saved-filters", JSON.stringify([
        { id: "1", name: "Old Name", project: "", filters: { status: "", type: "Bug", assignee: "" } },
      ]));
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Saved filters"));
      await user.click(screen.getByLabelText("Edit filter Old Name"));

      const renameInput = screen.getByLabelText("Rename filter");
      await user.clear(renameInput);
      await user.type(renameInput, "New Name");
      await user.click(screen.getByLabelText("Confirm rename"));

      expect(screen.getByText("New Name")).toBeInTheDocument();
      expect(screen.queryByText("Old Name")).not.toBeInTheDocument();
    });

    it("Given a saved filter exists, when delete is clicked, then the filter is removed", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-saved-filters", JSON.stringify([
        { id: "1", name: "To Delete", project: "", filters: { status: "", type: "Bug", assignee: "" } },
      ]));
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Saved filters"));
      expect(screen.getByText("To Delete")).toBeInTheDocument();

      await user.click(screen.getByLabelText("Delete filter To Delete"));
      expect(screen.queryByText("To Delete")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Persist saved filters in localStorage (8.4)", () => {
    it("Given a filter is saved, then it is persisted to localStorage", async () => {
      const user = userEvent.setup();
      vi.spyOn(window, "prompt").mockReturnValue("Persisted Filter");
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await selectSearchableOption(user, screen, "Filter by type", "Bug");
      await user.click(screen.getByLabelText("Save current filter"));

      const stored = JSON.parse(localStorage.getItem("jira-ui-saved-filters") || "[]");
      expect(stored).toHaveLength(1);
      expect(stored[0].name).toBe("Persisted Filter");
      expect(stored[0].filters.type).toBe("Bug");
    });

    it("Given a filter is deleted, then localStorage is updated", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-saved-filters", JSON.stringify([
        { id: "1", name: "Will Delete", project: "", filters: { status: "", type: "Bug", assignee: "" } },
      ]));
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Saved filters"));
      await user.click(screen.getByLabelText("Delete filter Will Delete"));

      const stored = JSON.parse(localStorage.getItem("jira-ui-saved-filters") || "[]");
      expect(stored).toHaveLength(0);
    });

    it("Given a filter is renamed, then localStorage is updated with the new name", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-saved-filters", JSON.stringify([
        { id: "1", name: "Original", project: "", filters: { status: "", type: "Bug", assignee: "" } },
      ]));
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Saved filters"));
      await user.click(screen.getByLabelText("Edit filter Original"));

      const renameInput = screen.getByLabelText("Rename filter");
      await user.clear(renameInput);
      await user.type(renameInput, "Renamed");
      await user.click(screen.getByLabelText("Confirm rename"));

      const stored = JSON.parse(localStorage.getItem("jira-ui-saved-filters") || "[]");
      expect(stored[0].name).toBe("Renamed");
    });
  });
});
