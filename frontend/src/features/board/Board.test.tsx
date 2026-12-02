import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { setupFetchMock } from "../../test/fetchMock";
import { mockIssueDetail } from "../../test/fixtures";
import { chooseOption, createWrapper, fetchCalls } from "../../test/utils";

/* ── Board View (Kanban) ── */

describe("Feature: Board view displays issues in Kanban columns", () => {
  describe("Scenario: Board shows three columns grouped by status category", () => {
    it("Given the board view is active, then three columns (To Do, In Progress, Done) should be visible", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      const boardBtn = screen.getByRole("tab", { name: /board/i });
      await user.click(boardBtn);

      const board = await screen.findByRole("region", { name: /Kanban board/ });
      expect(within(board).getByText("To Do")).toBeInTheDocument();
      expect(within(board).getByText("In Progress")).toBeInTheDocument();
      expect(within(board).getByText("Done")).toBeInTheDocument();
    });
  });

  describe("Scenario: Issues are grouped into the correct columns", () => {
    it("Given PROJ-2 has category 'new', then it should appear in the To Do column", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const todoColumn = await screen.findByTestId("board-column-new");
      expect(within(todoColumn).getByText("PROJ-2")).toBeInTheDocument();
    });

    it("Given PROJ-1 has category 'indeterminate', then it should appear in the In Progress column", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const inProgressColumn = await screen.findByTestId("board-column-indeterminate");
      expect(within(inProgressColumn).getByText("PROJ-1")).toBeInTheDocument();
    });

    it("Given PROJ-3 has category 'done', then it should appear in the Done column", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const doneColumn = await screen.findByTestId("board-column-done");
      expect(within(doneColumn).getByText("PROJ-3")).toBeInTheDocument();
    });
  });

  describe("Scenario: Each column shows the issue count", () => {
    it("Given 1 issue per category, then each column header should show count 1", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      await screen.findByTestId("board-column-new");

      const columns = screen.getAllByTestId(/board-column-/);
      for (const col of columns) {
        expect(within(col).getByText("1")).toBeInTheDocument();
      }
    });
  });
});

describe("Feature: Board view issue cards display key, summary, priority, assignee", () => {
  describe("Scenario: Card shows issue key and summary", () => {
    it("Given the board view is active, then cards should show issue key and summary text", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      expect(within(card).getByText("PROJ-1")).toBeInTheDocument();
      expect(within(card).getByText("Implement login page")).toBeInTheDocument();
    });
  });

  describe("Scenario: Card shows priority icon", () => {
    it("Given PROJ-1 has High priority, then the card should show the priority indicator", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      expect(within(card).getByTitle("High")).toBeInTheDocument();
    });
  });

  describe("Scenario: Card shows assignee initials when no avatar URL", () => {
    it("Given PROJ-1 is assigned to Alice Martin with empty avatarUrl, then the card should show initials 'AM'", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      expect(within(card).getByTitle("Alice Martin")).toBeInTheDocument();
      expect(within(card).getByText("AM")).toBeInTheDocument();
    });
  });

  describe("Scenario: Card for unassigned issue does not show avatar", () => {
    it("Given PROJ-2 has no assignee, then the card shows the Unassigned placeholder, not someone's avatar or initials", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-2/ });
      expect(within(card).getByRole("img", { name: "Unassigned" })).toBeInTheDocument();
      expect(within(card).queryByText(/^[A-Z]{1,2}$/)).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Clicking a card opens the issue detail panel", () => {
    it("Given the board view shows PROJ-1, when clicking the card, then the detail panel should open", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      await user.click(card);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(panel).toBeInTheDocument();
      expect(within(panel).getByText("PROJ-1")).toBeInTheDocument();
    });
  });
});

describe("Feature: Board view supports swimlanes", () => {
  describe("Scenario: Swimlane dropdown defaults to None", () => {
    it("Given the board view is active, then the swimlane selector should default to None", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const swimlaneSelect = await screen.findByLabelText("Swimlane grouping");
      expect(swimlaneSelect).toHaveTextContent("None");
    });
  });

  describe("Scenario: Selecting Assignee swimlane groups cards by assignee", () => {
    it("Given the board view is active, when selecting Assignee swimlane, then swimlane headers should appear", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));
      const swimlaneSelect = await screen.findByLabelText("Swimlane grouping");
      await chooseOption(user, swimlaneSelect, "Assignee");

      // Should see assignee swimlane labels
      expect(await screen.findByLabelText("Swimlane Alice Martin")).toBeInTheDocument();
    });
  });

  describe("Scenario: Selecting Priority swimlane groups cards by priority", () => {
    it("Given the board view is active, when selecting Priority swimlane, then priority swimlane headers should appear", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));
      const swimlaneSelect = await screen.findByLabelText("Swimlane grouping");
      await chooseOption(user, swimlaneSelect, "Priority");

      // Should see priority swimlane labels
      expect(await screen.findByLabelText("Swimlane High")).toBeInTheDocument();
      expect(screen.getByLabelText("Swimlane Medium")).toBeInTheDocument();
      expect(screen.getByLabelText("Swimlane Low")).toBeInTheDocument();
    });
  });

  describe("Scenario: Swimlane headers are collapsible", () => {
    it("Given the Priority swimlane is active, when clicking a swimlane header, then its cards should toggle visibility", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));
      const swimlaneSelect = await screen.findByLabelText("Swimlane grouping");
      await chooseOption(user, swimlaneSelect, "Priority");

      const highSwimlane = await screen.findByLabelText("Swimlane High");
      expect(highSwimlane).toHaveAttribute("aria-expanded", "true");

      // Collapse
      await user.click(highSwimlane);
      expect(highSwimlane).toHaveAttribute("aria-expanded", "false");

      // Expand again
      await user.click(highSwimlane);
      expect(highSwimlane).toHaveAttribute("aria-expanded", "true");
    });
  });

  describe("Scenario: Unassigned issues grouped under 'Unassigned' swimlane", () => {
    it("Given PROJ-2 has no assignee, when Assignee swimlane is active, then PROJ-2 should be in 'Unassigned' swimlane", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));
      const swimlaneSelect = await screen.findByLabelText("Swimlane grouping");
      await chooseOption(user, swimlaneSelect, "Assignee");

      expect(await screen.findByLabelText("Swimlane Unassigned")).toBeInTheDocument();
    });
  });
});

describe("Feature: Board view drag-and-drop triggers status transition", () => {
  describe("Scenario: Board view has toggle buttons for switching views", () => {
    it("Given the app is loaded, then both Board and List view buttons should be visible", async () => {
      render(<App />, { wrapper: createWrapper() });

      expect(screen.getByRole("tab", { name: /board/i })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /list/i })).toBeInTheDocument();
    });

    it("Given the user clicks Board, then the board view should be shown and List view hidden", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      expect(await screen.findByRole("region", { name: /Kanban board/ })).toBeInTheDocument();
      // List table should not be present
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Board cards show issue type", () => {
    it("Given PROJ-1 is a Story, then the card should display 'Story'", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      expect(within(card).getByText("Story")).toBeInTheDocument();
      expect(within(card).getByTestId("issue-type-icon")).toHaveAttribute("src", "/api/issuetypes/10001/icon");
    });

    it("Given PROJ-1 has a priority and an assignee, then the priority sits right before the assignee avatar", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      const avatar = within(card).getByTitle("Alice Martin");
      const priority = within(card).getByLabelText("Priority: High");
      expect(priority.nextElementSibling).toBe(avatar);
    });

    it("Given an unassigned issue, then its card shows an Unassigned placeholder after the priority", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-2/ });
      const priority = within(card).getByLabelText(/^Priority:/);
      expect(priority.nextElementSibling).toBe(within(card).getByRole("img", { name: "Unassigned" }));
    });
  });
});

describe("Feature: Board view quick-action arrows for mobile", () => {
  describe("Scenario: Arrow buttons appear on board cards", () => {
    it("Given PROJ-1 is In Progress, then it should have both left and right arrow buttons", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      expect(within(card).getByRole("button", { name: /Move PROJ-1 left/ })).toBeInTheDocument();
      expect(within(card).getByRole("button", { name: /Move PROJ-1 right/ })).toBeInTheDocument();
    });
  });

  describe("Scenario: Left arrow hidden on To Do cards", () => {
    it("Given PROJ-2 is in To Do, then it should not have a left arrow button", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-2/ });
      expect(within(card).queryByRole("button", { name: /Move PROJ-2 left/ })).not.toBeInTheDocument();
      expect(within(card).getByRole("button", { name: /Move PROJ-2 right/ })).toBeInTheDocument();
    });
  });

  describe("Scenario: Right arrow hidden on Done cards", () => {
    it("Given PROJ-3 is in Done, then it should not have a right arrow button", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-3/ });
      expect(within(card).getByRole("button", { name: /Move PROJ-3 left/ })).toBeInTheDocument();
      expect(within(card).queryByRole("button", { name: /Move PROJ-3 right/ })).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Tapping right arrow transitions issue to next category", () => {
    it("Given PROJ-1 is In Progress, when right arrow is tapped, then it should fetch transitions and POST the Done transition", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      await user.click(within(card).getByRole("button", { name: /Move PROJ-1 right/ }));

      await waitFor(() => {
        const calls = fetchCalls();
        // Should have fetched issue detail for transitions
        const detailCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && !(c[1] as RequestInit)?.method
        );
        expect(detailCall).toBeDefined();
        // Should have posted the transition
        const transitionCall = calls.find(
          (c: unknown[]) => (c[0] as string).includes("/api/issues/PROJ-1/transition") && (c[1] as RequestInit)?.method === "POST"
        );
        expect(transitionCall).toBeDefined();
        const body = JSON.parse((transitionCall![1] as RequestInit).body as string);
        expect(body.transition_id).toBe("31"); // "Done" transition
      });
    });
  });

  describe("Scenario: Arrow buttons follow the workflow, not transition names", () => {
    it("Given the only done transition is named 'Ship it', when right arrow is tapped, then that transition is used", async () => {
      setupFetchMock({ issueDetail: { ...mockIssueDetail, transitions: [
        { id: "21", name: "Back to backlog", toStatusId: "1", toStatus: "Backlog", toCategory: "new" },
        { id: "88", name: "Ship it", toStatusId: "9", toStatus: "Public release", toCategory: "done" },
      ] } });
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /board/i }));
      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      await user.click(within(card).getByRole("button", { name: /Move PROJ-1 right/ }));

      await waitFor(() => {
        const post = fetchCalls().find((c: unknown[]) => (c[0] as string).includes("/api/issues/PROJ-1/transition") && (c[1] as RequestInit)?.method === "POST");
        expect(JSON.parse((post![1] as RequestInit).body as string).transition_id).toBe("88");
      });
    });

    it("Given no transition reaches the target column, when right arrow is tapped, then nothing is posted", async () => {
      setupFetchMock({ issueDetail: { ...mockIssueDetail, transitions: [
        { id: "21", name: "Done", toStatusId: "1", toStatus: "Backlog", toCategory: "new" },
      ] } });
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /board/i }));
      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      await user.click(within(card).getByRole("button", { name: /Move PROJ-1 right/ }));

      await waitFor(() => expect(fetchCalls().some((c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/))).toBe(true));
      expect(fetchCalls().some((c: unknown[]) => (c[0] as string).includes("/transition") && (c[1] as RequestInit)?.method === "POST")).toBe(false);
    });
  });

  describe("Scenario: Arrow buttons have accessible group labels", () => {
    it("Given PROJ-1 is on the board, then its arrow buttons should be in a group labeled 'Move PROJ-1'", async () => {
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: /board/i }));

      const card = await screen.findByRole("article", { name: /Issue PROJ-1/ });
      expect(within(card).getByRole("group", { name: /Move PROJ-1/ })).toBeInTheDocument();
    });
  });
});

describe("Feature: Real Jira board columns", () => {
  const epic = { key: "PROJ-100", summary: "Login epic", status: { name: "In Progress", category: "indeterminate" }, type: { name: "Epic", iconUrl: "" }, color: "dark_teal" };
  const card = (key: string, statusId: string, statusName: string, parent: object | null = null) => ({
    id: key, key, summary: `Summary ${key}`, status: { id: statusId, name: statusName, category: "indeterminate" },
    priority: { name: "Medium", iconUrl: "" }, assignee: null, type: { name: "Story", iconUrl: "" }, updated: "2026-03-01T00:00:00Z", parent,
  });
  const boardPayload = {
    board: { id: 7, name: "PROJ Kanban", type: "kanban" },
    columns: [
      { name: "Ready for engineer", statusIds: ["10"], isBacklog: false },
      { name: "Code review", statusIds: ["20"], isBacklog: false },
      { name: "Done", statusIds: ["30"], isBacklog: false },
    ],
    hasBacklog: true,
    doneDays: 14,
    issues: [card("PROJ-1", "10", "Ready for engineer", epic), card("PROJ-2", "20", "Code review"), card("PROJ-3", "30", "Done", epic)],
    total: 3,
    truncated: false,
  };

  function useBoardMock(transitions = [{ id: "41", name: "Send to review", toStatusId: "20" }]) {
    localStorage.setItem("jira-ui-project", JSON.stringify("PROJ"));
    localStorage.setItem("jira-ui-view", JSON.stringify("board"));
    const inner = globalThis.fetch;
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      if (u.match(/\/api\/boards\/7\/issues/)) return ok(boardPayload);
      if (u.match(/\/api\/boards\?project=PROJ/)) return ok({ boards: [{ id: 7, name: "PROJ Kanban", type: "kanban", projectKey: "PROJ" }] });
      if (u.match(/\/api\/issues\/PROJ-1$/) && !init?.method) return ok({ ...mockIssueDetail, transitions });
      return inner(url, init);
    }) as typeof fetch;
  }

  it("Given the project has a board, then its own columns are shown with each issue in its status's column", async () => {
    useBoardMock();
    render(<App />, { wrapper: createWrapper() });

    const board = await screen.findByTestId("jira-board");
    const headers = within(board).getAllByTestId("board-column-header").map((h) => h.textContent);
    expect(headers).toEqual(["Ready for engineer1", "Code review1", "Done1"]);
    const cells = within(board).getAllByTestId("board-cell");
    expect(within(cells[0]).getByText("PROJ-1")).toBeInTheDocument();
    expect(within(cells[1]).getByText("PROJ-2")).toBeInTheDocument();
    expect(within(cells[2]).getByText("PROJ-3")).toBeInTheDocument();
    const chip = within(cells[0]).getByTestId("card-parent");
    expect(chip).toHaveTextContent("Login epic");
    expect(chip).toHaveAttribute("data-color", "dark_teal"); // the epic's colour from Jira
    expect(chip.className).toContain("bg-teal-200");
    expect(within(board).getByText(/Done: last 14 days/)).toBeInTheDocument();
  });

  it("Given Epic swimlanes, then issues are grouped by epic with 'No epic' last", async () => {
    useBoardMock();
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    const board = await screen.findByTestId("jira-board");
    await chooseOption(user, within(board).getByLabelText("Swimlane grouping"), "Epic / parent");

    const lanes = within(board).getAllByTestId("board-lane");
    expect(lanes).toHaveLength(2);
    expect(lanes[0]).toHaveTextContent("Login epic");
    expect(lanes[0]).toHaveTextContent("PROJ-1");
    expect(lanes[0]).toHaveTextContent("PROJ-3");
    expect(lanes[1]).toHaveTextContent("No epic");
    expect(lanes[1]).toHaveTextContent("PROJ-2");
  });

  it("Given I move a card one column right, then the transition that lands in that column is used", async () => {
    useBoardMock([{ id: "99", name: "Close", toStatusId: "30" }, { id: "41", name: "Send to review", toStatusId: "20" }]);
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    await user.click(await screen.findByLabelText("Move PROJ-1 right"));

    await waitFor(() => {
      const post = fetchCalls().find(([url, init]) => url.endsWith("/api/issues/PROJ-1/transition") && init?.method === "POST");
      expect(post).toBeDefined();
      expect(JSON.parse(post![1]!.body as string)).toEqual({ transition_id: "41" });
    });
  });

  it("Given the workflow has no transition into the target column, then I am told and nothing is sent", async () => {
    useBoardMock([{ id: "99", name: "Close", toStatusId: "30" }]);
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    await user.click(await screen.findByLabelText("Move PROJ-1 right"));

    expect(await screen.findByRole("alert")).toHaveTextContent(/can't move from "Ready for engineer" to "Code review"/);
    expect(fetchCalls().some(([url, init]) => url.includes("/transition") && init?.method === "POST")).toBe(false);
  });
});
