import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { setupFetchMock } from "../../test/fetchMock";
import { chooseOption, createWrapper, fetchCalls } from "../../test/utils";

/** ☰ ▸ Create issue (the sidebar). */
async function openCreateModal() {
  await userEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));
  await userEvent.click(screen.getByRole("button", { name: /create issue/i }));
}

describe("Feature: Quick create modal — opening and closing (6.1)", () => {
  describe("Scenario: The header has no Create button", () => {
    it("Given the app is loaded, then Create is not in the header (it lives in the sidebar)", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      expect(screen.queryByRole("button", { name: "Create" })).not.toBeInTheDocument();
    });
  });


  describe("Scenario: Create issue in the sidebar opens the modal", () => {
    it("Given the app is loaded, when clicking Create issue in the sidebar, then the create modal should open", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await user.click(screen.getByRole("button", { name: "Toggle sidebar" }));
      await user.click(screen.getByRole("button", { name: /create issue/i }));

      expect(screen.getByRole("dialog", { name: /create issue/i })).toBeInTheDocument();
    });
  });

  describe("Scenario: Escape closes the create modal", () => {
    it("Given the create modal is open, when pressing Escape, then it should close", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();
      expect(screen.getByRole("dialog", { name: /create issue/i })).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /create issue/i })).not.toBeInTheDocument();
      });
    });
  });
});

describe("Feature: Quick create modal — form fields (6.2)", () => {
  describe("Scenario: Modal contains all required form fields", () => {
    it("Given the create modal is open, then it should have project, summary, type, priority, assignee, and description fields", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      expect(within(dialog).getByLabelText(/project/i)).toBeInTheDocument();
      expect(within(dialog).getByLabelText(/summary/i)).toBeInTheDocument();
      expect(within(dialog).getByLabelText(/type/i)).toBeInTheDocument();
      expect(within(dialog).getByLabelText(/priority/i)).toBeInTheDocument();
      expect(within(dialog).getByLabelText(/assignee/i)).toBeInTheDocument();
      expect(within(dialog).getByLabelText(/description/i)).toBeInTheDocument();
    });
  });

  describe("Scenario: Project dropdown is populated from API", () => {
    it("Given the create modal is open, then the project dropdown should list projects from the API", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      // Click the project SearchableSelect to open the dropdown
      await user.click(within(dialog).getByText("Select project..."));
      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });
      expect(screen.getByText(/PROJ — My Project/)).toBeInTheDocument();
    });
  });

  describe("Scenario: Type dropdown lists the chosen project's issue types", () => {
    it("Given no project is picked, then Type is disabled; once PROJ is picked, its own types are listed and Task is preselected", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      const typeSelect = within(dialog).getByLabelText(/type/i);
      expect(typeSelect).toBeDisabled();
      expect(typeSelect).toHaveTextContent("Pick a project");

      await chooseOption(user, within(dialog).getByLabelText(/^Project/), "PROJ — My Project");
      await waitFor(() => expect(typeSelect).toHaveTextContent("Task"));
      await user.click(typeSelect);
      const options = within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent);
      expect(options).toEqual(["Epic", "Story", "Task", "Bug", "Initiative"]);
      expect(fetchCalls().some(([u]) => String(u).includes("/api/projects/PROJ/issue-types"))).toBe(true);
    });

    it("Given the project has no Task type, then its first type is preselected and sent on create", async () => {
      setupFetchMock({ issueTypes: ["Story", "Bug"] });
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();
      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      await chooseOption(user, within(dialog).getByLabelText(/^Project/), "PROJ — My Project");
      await waitFor(() => expect(within(dialog).getByLabelText(/type/i)).toHaveTextContent("Story"));
      await user.type(within(dialog).getByLabelText(/summary/i), "No task here");
      await user.click(within(dialog).getByRole("button", { name: /^create$/i }));

      await waitFor(() => {
        const post = fetchCalls().find(([u, init]) => String(u).match(/\/api\/issues$/) && init?.method === "POST");
        expect(JSON.parse(post![1]!.body as string).issue_type).toBe("Story");
      });
    });
  });

  describe("Scenario: Priority dropdown is populated from API", () => {
    it("Given the create modal is open, then the priority dropdown should list priorities from the API", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      const prioritySelect = within(dialog).getByLabelText(/priority/i);
      expect(prioritySelect).toHaveTextContent("Default");
      await userEvent.click(prioritySelect);
      const listbox = screen.getByRole("listbox");
      // Options appear once /api/priorities answers (the open list re-renders).
      expect(await within(listbox).findByRole("option", { name: "Highest" })).toBeInTheDocument();
      expect(within(listbox).getByRole("option", { name: "High" })).toBeInTheDocument();
      expect(within(listbox).getByRole("option", { name: "Low" })).toBeInTheDocument();
    });
  });
});

describe("Feature: Quick create modal — form validation (6.3)", () => {
  describe("Scenario: Submitting without project shows error", () => {
    it("Given the create modal is open with no project selected, when clicking Create, then a project error should appear", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      await user.click(within(dialog).getByRole("button", { name: /^create$/i }));

      expect(within(dialog).getByText("Project is required")).toBeInTheDocument();
    });
  });

  describe("Scenario: Submitting without summary shows error", () => {
    it("Given the create modal has a project selected but no summary, when clicking Create, then a summary error should appear", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      // Select project via SearchableSelect
      await user.click(within(dialog).getByText("Select project..."));
      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });
      await user.click(screen.getByText(/PROJ — My Project/));
      await user.click(within(dialog).getByRole("button", { name: /^create$/i }));

      expect(within(dialog).getByText("Summary is required")).toBeInTheDocument();
    });
  });

  describe("Scenario: Errors clear when user fills in the fields", () => {
    it("Given validation errors are shown, when the user types a summary, then the summary error should disappear", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      await user.click(within(dialog).getByRole("button", { name: /^create$/i }));
      expect(within(dialog).getByText("Summary is required")).toBeInTheDocument();

      await user.type(within(dialog).getByLabelText(/summary/i), "New task");

      expect(within(dialog).queryByText("Summary is required")).not.toBeInTheDocument();
    });
  });
});

describe("Feature: Quick create modal — optimistic UI update (6.4)", () => {
  describe("Scenario: Creating an issue closes the modal and sends POST request", () => {
    it("Given the create modal is filled out, when submitting, then a POST request should be sent and the modal should close", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      // Select project via SearchableSelect
      await user.click(within(dialog).getByText("Select project..."));
      await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
      await user.click(screen.getByText(/PROJ — My Project/));
      await user.type(within(dialog).getByLabelText(/summary/i), "Brand new issue");
      await user.click(within(dialog).getByRole("button", { name: /^create$/i }));

      // Modal should close after successful creation
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /create issue/i })).not.toBeInTheDocument();
      });

      // Verify POST was called with correct data
      const postCall = fetchCalls().find(
        ([url, init]: [string, RequestInit?]) => url.toString().match(/\/api\/issues$/) && init?.method === "POST"
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse(postCall![1]!.body as string);
      expect(body.project).toBe("PROJ");
      expect(body.summary).toBe("Brand new issue");
      expect(body.issue_type).toBe("Task");
    });
  });

  describe("Scenario: API error shows error message in the modal", () => {
    it("Given the API returns an error, when submitting, then an error message should appear", async () => {
      setupFetchMock({ createError: true });
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await openCreateModal();

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      await user.click(within(dialog).getByText("Select project..."));
      await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
      await user.click(screen.getByText(/PROJ — My Project/));
      await user.type(within(dialog).getByLabelText(/summary/i), "Failing issue");
      await user.click(within(dialog).getByRole("button", { name: /^create$/i }));

      await waitFor(() => {
        expect(within(dialog).getByRole("alert")).toBeInTheDocument();
        expect(within(dialog).getByText(/failed to create issue/i)).toBeInTheDocument();
      });
    });
  });

  describe("Scenario: Create modal inherits the selected project", () => {
    it("Given a project is selected in the header, when opening the create modal via button, then the project field should be pre-filled", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      // Select a project in the header via SearchableSelect
      const projectBtns = screen.getAllByText("All Projects");
      await user.click(projectBtns[0]);
      await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
      await user.click(screen.getByText(/PROJ — My Project/));

      await user.click(screen.getByRole("button", { name: "Toggle sidebar" }));
      await user.click(screen.getByRole("button", { name: /create issue/i }));

      const dialog = screen.getByRole("dialog", { name: /create issue/i });
      // SearchableSelect shows the selected label as button text
      expect(within(dialog).getByText(/PROJ — My Project/)).toBeInTheDocument();
    });
  });
});

describe("Feature: Quick create — Assign to me", () => {
  it("Given a project is picked, when 'Assign to me' is chosen, then the field shows my name", async () => {
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");
    await openCreateModal();
    const dialog = screen.getByRole("dialog", { name: /create issue/i });
    await chooseOption(user, within(dialog).getByLabelText(/^Project/), "PROJ — My Project");

    const assignee = within(dialog).getByLabelText("Assignee");
    await user.click(assignee);
    await user.click(await within(screen.getByRole("listbox")).findByRole("option", { name: "Assign to me" }));
    expect(assignee).toHaveTextContent("Dana Lee");
  });
});
