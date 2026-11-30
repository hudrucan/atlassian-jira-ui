import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { setupFetchMock } from "../../test/fetchMock";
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

  describe("Scenario: Bulk transition follows each issue's workflow", () => {
    it("Given the workflow's done status is 'Public release' and only PROJ-1 can reach it, then the option shows 1/2 and only PROJ-1 moves", async () => {
      setupFetchMock({ bulkTransitions: {
        targets: [{ statusId: "10", name: "Public release", category: "done", transitions: { "PROJ-1": "77" } }],
        failed: [],
      } });
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByLabelText("Select PROJ-1"));
      await user.click(screen.getByLabelText("Select PROJ-2"));
      await waitFor(() => expect(fetchCalls().some(([u]) => String(u).includes("/api/issues/transitions?keys=PROJ-1&keys=PROJ-2"))).toBe(true));

      await chooseOption(user, screen.getByLabelText("Bulk transition"), "Public release (1/2)");

      await waitFor(() => expect(screen.getByText(/1\/2 succeeded, 1 failed/)).toBeInTheDocument());
      const posts = fetchCalls().filter(([u, init]: [string, RequestInit | undefined]) => String(u).includes("/transition") && init?.method === "POST");
      expect(posts).toHaveLength(1);
      expect(posts[0][0]).toContain("/api/issues/PROJ-1/transition");
      expect(JSON.parse(posts[0][1]!.body as string).transition_id).toBe("77");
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
});
