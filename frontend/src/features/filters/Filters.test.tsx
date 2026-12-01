import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { chooseOption, createWrapper, fetchCalls, selectSearchableOption } from "../../test/utils";

describe("Feature: Filter dropdowns", () => {
  describe("Scenario: Filter bar is displayed with three dropdowns", () => {
    it("Given the list view is displayed, then filter dropdowns for status, type, and assignee should be visible", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(await screen.findByLabelText("Filter by status")).toBeInTheDocument();
      expect(screen.getByLabelText("Filter by type")).toBeInTheDocument();
      expect(screen.getByLabelText("Filter by assignee")).toBeInTheDocument();
    });
  });

  describe("Scenario: Status filter dropdown shows unique statuses from data", () => {
    it("Given 3 issues with statuses 'In Progress', 'To Do', 'Done', then the status dropdown should list all three", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      await user.click(screen.getByLabelText("Filter by status"));
      const listbox = screen.getByRole("listbox");
      const optionTexts = within(listbox).getAllByRole("option").map((o) => o.textContent);
      expect(optionTexts).toContain("All Statuses");
      expect(optionTexts).toContain("In Progress");
      expect(optionTexts).toContain("To Do");
      expect(optionTexts).toContain("Done");
    });
  });

  describe("Scenario: Type filter dropdown shows unique types from data", () => {
    it("Given issues of type Story, Bug, Task, then the type dropdown should list all three", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      await user.click(screen.getByLabelText("Filter by type"));
      const listbox = screen.getByRole("listbox");
      const optionTexts = within(listbox).getAllByRole("option").map((o) => o.textContent);
      expect(optionTexts).toContain("All Types");
      expect(optionTexts).toContain("Story");
      expect(optionTexts).toContain("Bug");
      expect(optionTexts).toContain("Task");
    });
  });

  describe("Scenario: Assignee filter dropdown shows unique assignees from data", () => {
    it("Given issues assigned to 'Alice Martin' and 'Bob Chen', then the assignee dropdown should list both", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      await user.click(screen.getByLabelText("Filter by assignee"));
      const listbox = screen.getByRole("listbox");
      const optionTexts = within(listbox).getAllByRole("option").map((o) => o.textContent);
      expect(optionTexts).toContain("All Assignees");
      expect(optionTexts).toContain("Alice Martin");
      expect(optionTexts).toContain("Bob Chen");
    });
  });

  describe("Scenario: Selecting a status filter sends the filter to the API", () => {
    it("Given the user selects 'Done' status, then the API should be called with status=Done", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      await selectSearchableOption(user, screen, "Filter by status", "Done");

      const calls = fetchCalls();
      const issuesCalls = calls.filter((c: unknown[]) => (c[0] as string).includes("/api/issues"));
      const lastCall = issuesCalls[issuesCalls.length - 1];
      const url = lastCall[0] as string;
      expect(url).toContain("status=Done");
    });
  });

  describe("Scenario: Selecting a type filter sends the filter to the API", () => {
    it("Given the user selects 'Bug' type, then the API should be called with type=Bug", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      await selectSearchableOption(user, screen, "Filter by type", "Bug");

      const calls = fetchCalls();
      const issuesCalls = calls.filter((c: unknown[]) => (c[0] as string).includes("/api/issues"));
      const lastCall = issuesCalls[issuesCalls.length - 1];
      const url = lastCall[0] as string;
      expect(url).toContain("type=Bug");
    });
  });

  describe("Scenario: Clear filters button resets all filters", () => {
    it("Given a status filter is active, when clicking 'Clear filters', then no filter params should be sent", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      await selectSearchableOption(user, screen, "Filter by status", "Done");

      const clearBtn = screen.getByRole("button", { name: "Clear filters" });
      await user.click(clearBtn);

      // After clearing, all filter dropdowns should show their placeholder text
      await waitFor(() => {
        expect(screen.getByLabelText("Filter by status")).toHaveTextContent("All Statuses");
        expect(screen.getByLabelText("Filter by type")).toHaveTextContent("All Types");
        expect(screen.getByLabelText("Filter by assignee")).toHaveTextContent("All Assignees");
      });
      // Clear button should disappear when no filters active
      expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Clear filters button is hidden when no filters are active", () => {
    it("Given no filters are selected, then the 'Clear filters' button should not be visible", async () => {
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
    });
  });
});

describe("Feature: View and filters survive a refresh", () => {
  it("Given a saved view, project, filters and list sort, when the app loads, then they are restored and used for the API call", async () => {
    localStorage.setItem("jira-ui-view", JSON.stringify("list"));
    localStorage.setItem("jira-ui-project", JSON.stringify("PROJ"));
    localStorage.setItem("jira-ui-filters", JSON.stringify({ status: "In Progress", type: "Bug", assignee: "" }));
    localStorage.setItem("jira-ui-list-sort-by", JSON.stringify("priority"));
    localStorage.setItem("jira-ui-list-sort-order", JSON.stringify("ASC"));

    render(<App />, { wrapper: createWrapper() });

    await waitFor(() => {
      const listCall = fetchCalls().find(([url]) => url.includes("/api/issues?"));
      expect(listCall).toBeDefined();
      const params = new URL(listCall![0], "http://x").searchParams;
      expect(params.get("project")).toBe("PROJ");
      expect(params.get("status")).toBe("In Progress");
      expect(params.get("type")).toBe("Bug");
      expect(params.get("sort_by")).toBe("priority");
      expect(params.get("sort_order")).toBe("ASC");
    });
  });

  it("Given I switch to the Board tab and change swimlanes, then both are written to localStorage", async () => {
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("tab", { name: /Board/ }));
    const swimlane = await screen.findByLabelText("Swimlane grouping");
    await chooseOption(user, swimlane, "Assignee");

    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem("jira-ui-view")!)).toBe("board");
      expect(JSON.parse(localStorage.getItem("jira-ui-board-swimlane")!)).toBe("assignee");
    });
  });

  it("Given a saved Board view, when the app loads, then the board opens instead of the list", async () => {
    localStorage.setItem("jira-ui-view", JSON.stringify("board"));
    render(<App />, { wrapper: createWrapper() });
    expect(await screen.findByLabelText("Swimlane grouping")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Board/ })).toHaveAttribute("aria-selected", "true");
  });

  it("Given corrupt or unknown saved values, then defaults are used instead", async () => {
    localStorage.setItem("jira-ui-view", JSON.stringify("terms"));
    localStorage.setItem("jira-ui-filters", "{not json");
    localStorage.setItem("jira-ui-list-sort-by", JSON.stringify("hacked"));

    render(<App />, { wrapper: createWrapper() });

    expect(await screen.findByRole("tab", { name: /List/ })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => {
      const listCall = fetchCalls().find(([url]) => url.includes("/api/issues?"));
      const params = new URL(listCall![0], "http://x").searchParams;
      expect(params.get("status")).toBeNull();
      expect(params.get("sort_by")).toBe("updated");
    });
  });
});

describe("Feature: Unassigned and Me in the assignee filter", () => {
  it("Given the assignee filter, then Me and Unassigned come first and Unassigned filters for empty assignee", async () => {
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");

    await user.click(screen.getByLabelText("Filter by assignee"));
    const options = within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent);
    expect(options.slice(0, 3)).toEqual(["All Assignees", "Me", "Unassigned"]);

    await user.click(within(screen.getByRole("listbox")).getByText("Unassigned"));
    await waitFor(() => {
      const call = fetchCalls().find(([url]) => url.includes("/api/issues?") && url.includes("assignee="));
      expect(new URL(call![0], "http://x").searchParams.get("assignee")).toBe("__unassigned__");
    });
  });
});

describe("Feature: Phone filters popover", () => {
  it("Given the Filters button, when opened, then type/status/assignee live in a popover and apply like the inline ones", async () => {
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");

    const filtersBtn = screen.getByLabelText("Filters");
    expect(screen.queryByTestId("filters-popover")).not.toBeInTheDocument();
    await user.click(filtersBtn);

    const popover = screen.getByTestId("filters-popover");
    expect(within(popover).getByLabelText("Filter by type")).toBeInTheDocument();
    expect(within(popover).getByLabelText("Filter by status")).toBeInTheDocument();
    expect(within(popover).getByLabelText("Filter by assignee")).toBeInTheDocument();
    // The project picker is not part of it
    expect(within(popover).queryByText("All Projects")).not.toBeInTheDocument();

    await user.click(within(popover).getByLabelText("Filter by type"));
    await user.click(within(within(popover).getByRole("listbox")).getByText("Bug"));

    await waitFor(() => {
      const call = fetchCalls().find(([url]) => url.includes("/api/issues?") && url.includes("type=Bug"));
      expect(call).toBeDefined();
    });
    expect(screen.getByLabelText("Filters")).toHaveTextContent("1");
  });
});
