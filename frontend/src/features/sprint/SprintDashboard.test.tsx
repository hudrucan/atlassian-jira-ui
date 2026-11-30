import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { _handleSettingsUrl } from "../../test/fetchMock";
import { mockBurndown, mockIssues, mockProjects, mockSprintIssues, mockSprints, mockVelocity } from "../../test/fixtures";
import { createWrapper, fetchCalls } from "../../test/utils";

/* ── Sprint Dashboard (tasks 9.1–9.4) ── */

describe("Feature: Sprint dashboard shows active sprint overview", () => {
  describe("Scenario: Sprint view is accessible from nav", () => {
    it("Given the app is rendered, then there should be a Sprint nav button", async () => {
      render(<App />, { wrapper: createWrapper() });
      expect(screen.getByRole("tab", { name: /sprint/i })).toBeInTheDocument();
    });

    it("Given the app is rendered, when the user clicks Sprint, then the sprint dashboard loads", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByTestId("sprint-dashboard")).toBeInTheDocument();
    });

    it("Given the app is rendered, when the user presses 's', then the sprint view activates", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      await user.keyboard("s");
      expect(await screen.findByTestId("sprint-dashboard")).toBeInTheDocument();
    });
  });

  describe("Scenario: Active sprint overview displays name and dates (9.1)", () => {
    it("Given the sprint view is active, then the sprint name is displayed", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByTestId("sprint-name")).toHaveTextContent("Sprint 42");
    });

    it("Given the sprint view is active, then issue counts by status category are shown", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      const dashboard = await screen.findByTestId("sprint-dashboard");
      // Total issues = 4
      expect(within(dashboard).getByText("4")).toBeInTheDocument();
      // The category labels are displayed
      expect(within(dashboard).getByText("Total")).toBeInTheDocument();
      expect(within(dashboard).getByText("Progress")).toBeInTheDocument();
    });

    it("Given the sprint view is active, then completion percentage is shown", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByTestId("sprint-completion")).toHaveTextContent("25% complete");
    });
  });

  describe("Scenario: No active sprint shows fallback message", () => {
    it("Given no sprints exist, when sprint view is opened, then a message indicates no active sprint", async () => {
      const user = userEvent.setup();
      globalThis.fetch = vi.fn((url: string | URL | Request) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/sprints")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ sprints: [] }),
          } as Response);
        }
        if (urlStr.includes("/api/projects")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockProjects),
          } as Response);
        }
        if (urlStr.includes("/api/issues")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockIssues),
          } as Response);
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByTestId("no-active-sprint")).toBeInTheDocument();
      expect(screen.getByText("No active sprint")).toBeInTheDocument();
    });
  });
});

describe("Feature: Burndown chart shows remaining work over time (9.2)", () => {
  describe("Scenario: Burndown chart renders with data", () => {
    it("Given the sprint view is active, then the burndown chart section is displayed", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByText("Burndown Chart")).toBeInTheDocument();
    });
  });
});

describe("Feature: Velocity chart shows story points per sprint (9.3)", () => {
  describe("Scenario: Velocity chart renders with data", () => {
    it("Given the sprint view is active, then the velocity chart section is displayed", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByText("Velocity Chart")).toBeInTheDocument();
    });
  });
});

describe("Feature: Sprint scope change tracking (9.4)", () => {
  describe("Scenario: Scope changes are detected and displayed", () => {
    it("Given the sprint view is active, then the scope changes section is displayed", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByText("Scope Changes")).toBeInTheDocument();
    });

    it("Given sprint has issues added after start, then scope change count is shown", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByTestId("scope-change-count")).toHaveTextContent("+1");
    });

    it("Given sprint has scope changes, then added issue keys are listed", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByText("PROJ-4")).toBeInTheDocument();
      expect(screen.getByText("Added after sprint start")).toBeInTheDocument();
    });
  });
});

/* ── Sprint CRUD (tasks 9b.1–9b.5) ── */

describe("Feature: Create sprint (9b.1)", () => {
  describe("Scenario: Create sprint button and modal", () => {
    it("Given the sprint dashboard is active, then a Create Sprint button is visible", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      expect(await screen.findByTestId("create-sprint-btn")).toBeInTheDocument();
    });

    it("Given the sprint dashboard is active, when user clicks Create Sprint, then the create modal opens", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("create-sprint-btn"));
      expect(await screen.findByTestId("create-sprint-modal")).toBeInTheDocument();
      expect(screen.getByTestId("sprint-name-input")).toBeInTheDocument();
      expect(screen.getByTestId("sprint-goal-input")).toBeInTheDocument();
      expect(screen.getByTestId("sprint-start-date")).toBeInTheDocument();
      expect(screen.getByTestId("sprint-end-date")).toBeInTheDocument();
    });

    it("Given the create sprint modal is open, when user fills name and submits, then the API is called", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("create-sprint-btn"));
      await screen.findByTestId("create-sprint-modal");
      await user.type(screen.getByTestId("sprint-name-input"), "Sprint 43");
      await user.click(screen.getByTestId("create-sprint-submit"));
      await waitFor(() => {
        const calls = fetchCalls();
        const createCall = calls.find(([url, opts]: [string, RequestInit?]) => typeof url === "string" && url.match(/\/api\/sprints$/) && opts?.method === "POST");
        expect(createCall).toBeTruthy();
        const body = JSON.parse(createCall![1]!.body as string);
        expect(body.name).toBe("Sprint 43");
      });
    });

    it("Given the create sprint modal is open, when user clicks Cancel, then the modal closes", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("create-sprint-btn"));
      await screen.findByTestId("create-sprint-modal");
      await user.click(screen.getByRole("button", { name: /cancel/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("create-sprint-modal")).not.toBeInTheDocument();
      });
    });
  });
});

describe("Feature: Edit sprint (9b.2)", () => {
  describe("Scenario: Edit sprint modal with current values", () => {
    it("Given the sprint dashboard is active, when user clicks Edit, then the edit modal opens with current sprint data", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("edit-sprint-btn"));
      expect(await screen.findByTestId("edit-sprint-modal")).toBeInTheDocument();
      expect(screen.getByTestId("edit-sprint-name")).toHaveValue("Sprint 42");
      expect(screen.getByTestId("edit-sprint-goal")).toHaveValue("Complete login feature");
    });

    it("Given the edit modal is open, when user changes name and submits, then the PATCH API is called", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("edit-sprint-btn"));
      await screen.findByTestId("edit-sprint-modal");
      const nameInput = screen.getByTestId("edit-sprint-name");
      await user.clear(nameInput);
      await user.type(nameInput, "Sprint 42 Renamed");
      await user.click(screen.getByTestId("edit-sprint-submit"));
      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(([url, opts]: [string, RequestInit?]) => typeof url === "string" && url.match(/\/api\/sprints\/\d+$/) && opts?.method === "PATCH");
        expect(patchCall).toBeTruthy();
        const body = JSON.parse(patchCall![1]!.body as string);
        expect(body.name).toBe("Sprint 42 Renamed");
      });
    });
  });
});

describe("Feature: Start/Complete sprint (9b.3)", () => {
  describe("Scenario: Start sprint button with confirmation", () => {
    it("Given a future sprint is selected, when user clicks Start Sprint, then a confirmation dialog appears", async () => {
      // Override sprints to have a future sprint
      globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.includes("/api/sprints") && !urlStr.match(/\/api\/sprints\/\d+/)) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ sprints: [{ ...mockSprints.sprints[0], state: "future" }] }),
          } as Response);
        }
        if (urlStr.match(/\/api\/sprints\/\d+\/burndown/)) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockBurndown) } as Response);
        if (urlStr.match(/\/api\/sprints\/\d+\/velocity/)) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockVelocity) } as Response);
        if (urlStr.match(/\/api\/sprints\/\d+\/start/) && init?.method === "POST") return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: "ok" }) } as Response);
        if (urlStr.match(/\/api\/sprints\/\d+\/issues/)) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockSprintIssues) } as Response);
        if (urlStr.includes("/api/projects")) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockProjects) } as Response);
        if (urlStr.includes("/api/issues")) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockIssues) } as Response);
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
      });

      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      expect(screen.getByTestId("start-sprint-btn")).toBeInTheDocument();
      await user.click(screen.getByTestId("start-sprint-btn"));
      const dialog = await screen.findByTestId("confirm-dialog");
      expect(dialog).toBeInTheDocument();
      expect(within(dialog).getByRole("heading", { name: /Start Sprint/ })).toBeInTheDocument();
    });
  });

  describe("Scenario: Complete sprint button with confirmation", () => {
    it("Given an active sprint, when user clicks Complete Sprint, then a confirmation dialog appears", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      expect(screen.getByTestId("complete-sprint-btn")).toBeInTheDocument();
      await user.click(screen.getByTestId("complete-sprint-btn"));
      const dialog = await screen.findByTestId("confirm-dialog");
      expect(dialog).toBeInTheDocument();
      expect(within(dialog).getByRole("heading", { name: /Complete Sprint/ })).toBeInTheDocument();
    });

    it("Given the complete confirmation dialog is open, when user confirms, then the API is called", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("complete-sprint-btn"));
      await screen.findByTestId("confirm-dialog");
      await user.click(screen.getByTestId("confirm-action"));
      await waitFor(() => {
        const calls = fetchCalls();
        const completeCall = calls.find(([url, opts]: [string, RequestInit?]) => typeof url === "string" && url.match(/\/api\/sprints\/\d+\/complete/) && opts?.method === "POST");
        expect(completeCall).toBeTruthy();
      });
    });
  });
});

describe("Feature: Delete sprint (9b.4)", () => {
  describe("Scenario: Delete sprint with confirmation", () => {
    it("Given the sprint dashboard is active, when user clicks Delete, then a confirmation dialog appears", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("delete-sprint-btn"));
      const dialog = await screen.findByTestId("confirm-dialog");
      expect(dialog).toBeInTheDocument();
      expect(within(dialog).getByRole("heading", { name: /Delete Sprint/ })).toBeInTheDocument();
      expect(within(dialog).getByText(/cannot be undone/)).toBeInTheDocument();
    });

    it("Given the delete confirmation is open, when user confirms, then the DELETE API is called", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("delete-sprint-btn"));
      await screen.findByTestId("confirm-dialog");
      await user.click(screen.getByTestId("confirm-action"));
      await waitFor(() => {
        const calls = fetchCalls();
        const deleteCall = calls.find(([url, opts]: [string, RequestInit?]) => typeof url === "string" && url.match(/\/api\/sprints\/\d+$/) && opts?.method === "DELETE");
        expect(deleteCall).toBeTruthy();
      });
    });

    it("Given the delete confirmation is open, when user clicks Cancel, then the dialog closes", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("delete-sprint-btn"));
      await screen.findByTestId("confirm-dialog");
      await user.click(screen.getByRole("button", { name: /cancel/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument();
      });
    });
  });
});

describe("Feature: Manage sprint scope (9b.5)", () => {
  describe("Scenario: Add and remove issues from sprint", () => {
    it("Given the sprint dashboard is active, when user clicks Manage Scope, then the scope modal opens with current issues", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("manage-scope-btn"));
      expect(await screen.findByTestId("manage-scope-modal")).toBeInTheDocument();
      expect(screen.getByTestId("scope-issue-input")).toBeInTheDocument();
      expect(screen.getByTestId("add-issue-btn")).toBeInTheDocument();
    });

    it("Given the scope modal is open, when user types an issue key and clicks Add, then the POST API is called", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("manage-scope-btn"));
      await screen.findByTestId("manage-scope-modal");
      await user.type(screen.getByTestId("scope-issue-input"), "PROJ-5");
      await user.click(screen.getByTestId("add-issue-btn"));
      await waitFor(() => {
        const calls = fetchCalls();
        const addCall = calls.find(([url, opts]: [string, RequestInit?]) => typeof url === "string" && url.match(/\/api\/sprints\/\d+\/issues/) && opts?.method === "POST");
        expect(addCall).toBeTruthy();
        const body = JSON.parse(addCall![1]!.body as string);
        expect(body.issues).toContain("PROJ-5");
      });
    });

    it("Given the scope modal shows issues, when user clicks Remove on an issue, then the DELETE API is called", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("manage-scope-btn"));
      await screen.findByTestId("manage-scope-modal");
      const removeBtn = await screen.findByTestId("remove-issue-PROJ-1");
      await user.click(removeBtn);
      await waitFor(() => {
        const calls = fetchCalls();
        const removeCall = calls.find(([url, opts]: [string, RequestInit?]) => typeof url === "string" && url.match(/\/api\/sprints\/\d+\/issues\/PROJ-1/) && opts?.method === "DELETE");
        expect(removeCall).toBeTruthy();
      });
    });

    it("Given the scope modal shows issues, when user clicks an issue key, then the scope modal closes and the issue detail panel opens", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await user.click(screen.getByRole("tab", { name: /sprint/i }));
      await screen.findByTestId("sprint-dashboard");
      await user.click(screen.getByTestId("manage-scope-btn"));
      await screen.findByTestId("manage-scope-modal");
      const issueLink = await screen.findByTestId("scope-issue-link-PROJ-1");
      expect(issueLink).toHaveTextContent("PROJ-1");
      await user.click(issueLink);
      await waitFor(() => {
        expect(screen.queryByTestId("manage-scope-modal")).not.toBeInTheDocument();
      });
      expect(await screen.findByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument();
    });
  });
});
