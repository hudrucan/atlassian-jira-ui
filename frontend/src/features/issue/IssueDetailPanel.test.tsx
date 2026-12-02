import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { AGENT_RUNS_KEY } from "../../lib/preferences";
import { setupFetchMock } from "../../test/fetchMock";
import { detailWithAttachments, mockIssueDetail } from "../../test/fixtures";
import { chooseOption, createWrapper, fetchCalls, fetchMock, openIssuePanel } from "../../test/utils";

/* ── Issue Detail Panel Tests ── */

describe("Feature: Issue detail panel opens on row click", () => {
  describe("Scenario: Clicking an issue row opens the detail panel", () => {
    it("Given the list view shows PROJ-1, when clicking the PROJ-1 row, then the detail panel should open and fetch issue details", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      await screen.findByText("PROJ-1");
      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(panel).toBeInTheDocument();

      const calls = fetchCalls();
      const detailCall = calls.find((c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/));
      expect(detailCall).toBeDefined();
    });
  });

  describe("Scenario: Detail panel shows the issue key and type", () => {
    it("Given the detail panel is open for PROJ-1, then the issue key and type should be displayed", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("PROJ-1")).toBeInTheDocument();
      expect(within(panel).getByText("Story")).toBeInTheDocument();
    });
  });

  describe("Scenario: Detail panel has a close button", () => {
    it("Given the detail panel is open, when clicking the close button, then the panel should close", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const closeBtn = within(panel).getByLabelText("Close detail panel");
      await user.click(closeBtn);

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /Issue detail/ })).not.toBeInTheDocument();
      });
    });
  });
});

describe("Feature: ADF description rendering", () => {
  describe("Scenario: Paragraphs with bold text are rendered", () => {
    it("Given the issue has an ADF description with bold text, then the bold text should render with <strong>", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const strong = within(panel).getByText("login page");
      expect(strong.tagName).toBe("STRONG");
    });
  });

  describe("Scenario: Headings are rendered", () => {
    it("Given the ADF has a level 2 heading 'Requirements', then it should render as a heading", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const headings = within(panel).getAllByRole("heading", { level: 2 });
      const requirementsHeading = headings.find((h) => h.textContent === "Requirements");
      expect(requirementsHeading).toBeTruthy();
    });
  });

  describe("Scenario: Bullet lists are rendered", () => {
    it("Given the ADF has a bullet list, then the list items should render", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("Email validation")).toBeInTheDocument();
      expect(within(panel).getByText("Password strength meter")).toBeInTheDocument();
    });
  });

  describe("Scenario: Code blocks are rendered", () => {
    it("Given the ADF has a code block, then it should render in a <pre> element", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const codeText = within(panel).getByText("const login = () => {};");
      expect(codeText.closest("pre")).toBeTruthy();
    });
  });

  describe("Scenario: Links are rendered", () => {
    it("Given the ADF has a link mark, then it should render as an anchor tag", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const link = within(panel).getByText("docs");
      expect(link.tagName).toBe("A");
      expect(link).toHaveAttribute("href", "https://example.com");
    });
  });
});

describe("Feature: Rich text description editing", () => {
  describe("Scenario: Edit button is shown next to ADF description", () => {
    it("Given the issue has an ADF description, then an Edit button should be visible", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByLabelText("Edit description")).toBeInTheDocument();
    });
  });

  describe("Scenario: Clicking Edit shows a rich text editor with toolbar", () => {
    it("Given the ADF description is displayed, when clicking Edit, then a rich text editor with formatting toolbar should appear", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit description"));

      // The editor loads on first use.
      const editor = await within(panel).findByLabelText("Rich text editor");
      expect(editor).toBeInTheDocument();

      // Toolbar should be present with formatting buttons
      const toolbar = within(panel).getByRole("toolbar", { name: /Formatting toolbar/ });
      expect(toolbar).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Bold")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Italic")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Strikethrough")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Code")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Heading 1")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Heading 2")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Heading 3")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Bullet list")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Ordered list")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Link")).toBeInTheDocument();
      expect(within(toolbar).getByLabelText("Code block")).toBeInTheDocument();
    });
  });

  describe("Scenario: Rich text editor pre-fills with existing ADF content", () => {
    it("Given the issue has an ADF description with bold text, when clicking Edit, then the editor should contain the text content", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit description"));

      // The TipTap editor renders content in a contenteditable div
      const editorArea = within(panel).getByLabelText("Rich text editor");
      expect(editorArea).toHaveTextContent(/Build a/);
      expect(editorArea).toHaveTextContent(/login page/);
    });
  });

  describe("Scenario: Saving description sends ADF via PATCH request", () => {
    it("Given the rich text editor is open, when clicking Save, then a PATCH request should be sent with description_adf", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit description"));
      await user.click(within(panel).getByText("Save"));

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.description_adf).toBeDefined();
        expect(body.description_adf.type).toBe("doc");
        expect(body.description_adf.version).toBe(1);
        expect(body.description_adf.content).toBeInstanceOf(Array);
      });
    });
  });

  describe("Scenario: Cancelling rich text edit returns to ADF view", () => {
    it("Given the rich text editor is open, when clicking Cancel, then the ADF rendered view should return without saving", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit description"));

      // Editor should be present
      expect(within(panel).getByLabelText("Rich text editor")).toBeInTheDocument();

      await user.click(within(panel).getByText("Cancel"));

      // Editor should be gone, ADF rendered content should be back
      expect(within(panel).queryByLabelText("Rich text editor")).not.toBeInTheDocument();
      expect(within(panel).getByText("login page")).toBeInTheDocument();

      // No PATCH should have been sent
      const calls = fetchCalls();
      const patchCall = calls.find(
        (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
      );
      expect(patchCall).toBeUndefined();
    });
  });

  describe("Scenario: Pressing Escape cancels rich text editing", () => {
    it("Given the rich text editor is open, when pressing Escape, then editing should cancel without saving", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit description"));

      const editorWrapper = within(panel).getByLabelText("Rich text editor");
      expect(editorWrapper).toBeInTheDocument();

      // Press Escape within the editor area
      const editableDiv = editorWrapper.querySelector("[contenteditable]");
      if (editableDiv) {
        editableDiv.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      } else {
        await user.keyboard("{Escape}");
      }

      await waitFor(() => {
        expect(within(panel).queryByLabelText("Rich text editor")).not.toBeInTheDocument();
      });
      expect(within(panel).getByText("login page")).toBeInTheDocument();
    });
  });

  describe("Scenario: Edit button always shown for description", () => {
    it("Given the issue has no ADF description, then an Add button appears and opens the rich text editor", async () => {
      setupFetchMock({
        issueDetail: {
          ...mockIssueDetail,
          descriptionAdf: null,
          description: "Plain text description",
        },
      });

      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      // An Add button replaces Edit when there is no description yet
      expect(within(panel).getByTestId("description-empty")).toHaveTextContent("No description.");
      const editBtn = within(panel).getByTitle("Add description");
      expect(editBtn).toBeInTheDocument();
      // Clicking opens the rich text editor
      await user.click(editBtn);
      expect(within(panel).getByLabelText("Rich text editor")).toBeInTheDocument();
    });
  });

  describe("Scenario: ADF marks are preserved in round-trip conversion", () => {
    it("Given the issue has bold text in ADF, when saving from the editor, then the ADF should preserve strong marks", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit description"));

      // Save without changes — ADF should round-trip with strong marks preserved
      await user.click(within(panel).getByText("Save"));

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        const adf = body.description_adf;
        // Find the paragraph with bold text
        const paragraph = adf.content?.find((n: { type: string }) => n.type === "paragraph");
        expect(paragraph).toBeDefined();
        const boldNode = paragraph.content?.find(
          (n: { marks?: { type: string }[] }) => n.marks?.some((m: { type: string }) => m.type === "strong")
        );
        expect(boldNode).toBeDefined();
      });
    });
  });
});

describe("Feature: Inline editing", () => {
  describe("Scenario: Summary can be edited inline", () => {
    it("Given the detail panel is open, when clicking the summary and changing it, then a PATCH request should be sent", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const editBtn = within(panel).getByLabelText("Edit summary");
      await user.click(editBtn);

      const input = within(panel).getByLabelText("summary");
      await user.clear(input);
      await user.type(input, "Updated login page");
      await user.keyboard("{Enter}");

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.summary).toBe("Updated login page");
      });
    });
  });

  describe("Scenario: Editing summary can be cancelled with Escape", () => {
    it("Given the summary is being edited, when pressing Escape, then editing should cancel without saving", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const editBtn = within(panel).getByLabelText("Edit summary");
      await user.click(editBtn);

      const input = within(panel).getByLabelText("summary");
      await user.clear(input);
      await user.type(input, "Should not save");
      await user.keyboard("{Escape}");

      expect(within(panel).queryByLabelText("summary")).not.toBeInTheDocument();
      const calls = fetchCalls();
      const patchCall = calls.find(
        (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
      );
      expect(patchCall).toBeUndefined();
    });
  });

  describe("Scenario: Priority can be changed via dropdown", () => {
    it("Given the detail panel is open, when editing priority and selecting 'Medium', then a PATCH request should be sent with priority=Medium", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const editBtn = within(panel).getByLabelText("Edit priority");
      await user.click(editBtn);

      // InlineEditSelect auto-opens the SearchableSelect — click the option directly
      const listbox = await screen.findByRole("listbox");
      await user.click(within(listbox).getByText("Medium"));

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.priority).toBe("Medium");
      });
    });
  });
});

describe("Feature: Status transitions", () => {
  describe("Scenario: Transition dropdown shows available transitions", () => {
    it("Given the issue has transitions 'To Do' and 'Done', then the status dropdown should list them", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const transitionSelect = within(panel).getByLabelText("Transition status");
      expect(transitionSelect).toHaveTextContent("In Progress"); // current status on the button
      await user.click(transitionSelect);
      const options = within(screen.getByRole("listbox")).getAllByRole("option");
      const optionTexts = options.map((o) => o.textContent);
      expect(optionTexts).toContain("To Do");
      expect(optionTexts).toContain("Done");
    });
  });

  describe("Scenario: Selecting a transition sends a POST request", () => {
    it("Given the transition dropdown shows 'Done', when selecting it, then a POST should be sent with transition_id", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const transitionSelect = within(panel).getByLabelText("Transition status");
      await chooseOption(user, transitionSelect, "Done");

      await waitFor(() => {
        const calls = fetchCalls();
        const transitionCall = calls.find(
          (c: unknown[]) => (c[0] as string).includes("/api/issues/PROJ-1/transition") && (c[1] as RequestInit)?.method === "POST"
        );
        expect(transitionCall).toBeDefined();
        const body = JSON.parse((transitionCall![1] as RequestInit).body as string);
        expect(body.transition_id).toBe("31");
      });
    });
  });
});

describe("Feature: Issue metadata display", () => {
  describe("Scenario: Labels are displayed", () => {
    it("Given the issue has labels 'frontend' and 'auth', then both labels should be visible", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("frontend")).toBeInTheDocument();
      expect(within(panel).getByText("auth")).toBeInTheDocument();
    });
  });

  describe("Scenario: Reporter is displayed", () => {
    it("Given the issue reporter is 'Carol Davis', then the reporter name should be visible", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("Carol Davis")).toBeInTheDocument();
    });
  });

  describe("Scenario: Due date is displayed", () => {
    it("Given the issue has due date '2026-03-15', then '2026-03-15' should be visible", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("2026-03-15")).toBeInTheDocument();
    });
  });

  describe("Scenario: Created and updated timestamps are displayed", () => {
    it("Given the issue was created and updated, then both timestamps should be visible in the panel", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const createdLabel = within(panel).getByText("Created");
      expect(createdLabel).toBeInTheDocument();
      const updatedLabel = within(panel).getByText("Updated");
      expect(updatedLabel).toBeInTheDocument();
    });
  });

  describe("Scenario: Assignee is displayed", () => {
    it("Given the issue is assigned to 'Alice Martin', then the assignee should be visible in the detail panel", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await waitFor(() => {
        const editBtn = within(panel).getByLabelText("Edit assignee");
        expect(editBtn).toHaveTextContent("Alice Martin");
      });
    });
  });

  describe("Scenario: Issue with no labels shows 'None'", () => {
    it("Given the issue has no labels, then 'None' should be displayed", async () => {
      const user = userEvent.setup();
      setupFetchMock({ issueDetail: { ...mockIssueDetail, labels: [] } });

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("None")).toBeInTheDocument();
    });
  });
});

describe("Feature: Assignee dropdown with project members", () => {
  describe("Scenario: Assignee field shows a dropdown with project members", () => {
    it("Given the detail panel is open and members are loaded, when clicking the assignee, then a dropdown with project members should appear", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await waitFor(() => {
        expect(within(panel).getByLabelText("Edit assignee")).toBeInTheDocument();
      });

      await user.click(within(panel).getByLabelText("Edit assignee"));

      // SearchableSelect opens a listbox
      const listbox = screen.getByRole("listbox");
      const optionTexts = within(listbox).getAllByRole("option").map((o) => o.textContent);
      expect(optionTexts).toContain("Alice Martin");
      expect(optionTexts).toContain("Bob Chen");
      expect(optionTexts).toContain("Carol Davis");
    });
  });

  describe("Scenario: Selecting an assignee sends accountId in PATCH request", () => {
    it("Given the assignee dropdown is open, when selecting 'Bob Chen', then a PATCH request should be sent with Bob's accountId", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await waitFor(() => {
        expect(within(panel).getByLabelText("Edit assignee")).toBeInTheDocument();
      });

      await user.click(within(panel).getByLabelText("Edit assignee"));
      // InlineEditSelect auto-opens — click option directly
      const listbox = await screen.findByRole("listbox");
      await user.click(within(listbox).getByText("Bob Chen"));

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.assignee).toBe("def456");
      });
    });
  });

  describe("Scenario: Assignee dropdown includes Unassigned placeholder", () => {
    it("Given the assignee dropdown is open, then it should include an 'Unassigned' option", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await waitFor(() => {
        expect(within(panel).getByLabelText("Edit assignee")).toBeInTheDocument();
      });

      await user.click(within(panel).getByLabelText("Edit assignee"));
      const listbox = screen.getByRole("listbox");
      const optionTexts = within(listbox).getAllByRole("option").map((o) => o.textContent);
      expect(optionTexts).toContain("Unassigned");
    });
  });
});

describe("Feature: Priority dropdown with fetched priorities", () => {
  describe("Scenario: Priority dropdown shows priorities fetched from API", () => {
    it("Given the detail panel is open, when clicking edit priority, then the dropdown should list priorities from the API", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const editBtn = within(panel).getByLabelText("Edit priority");
      await user.click(editBtn);

      const listbox = screen.getByRole("listbox");
      const optionTexts = within(listbox).getAllByRole("option").map((o) => o.textContent);
      expect(optionTexts).toContain("Highest");
      expect(optionTexts).toContain("High");
      expect(optionTexts).toContain("Medium");
      expect(optionTexts).toContain("Low");
      expect(optionTexts).toContain("Lowest");
    });
  });

  describe("Scenario: Priorities API is called when panel opens", () => {
    it("Given the detail panel is opened, then a GET request should be made to /api/priorities", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      await screen.findByRole("dialog", { name: /Issue detail/ });

      await waitFor(() => {
        const calls = fetchCalls();
        const prioritiesCall = calls.find(
          (c: unknown[]) => (c[0] as string).includes("/api/priorities")
        );
        expect(prioritiesCall).toBeDefined();
      });
    });
  });

  describe("Scenario: Members API is called when panel opens with project context", () => {
    it("Given the detail panel is opened for an issue with project key, then a GET request should be made to /api/projects/{key}/members", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      await screen.findByRole("dialog", { name: /Issue detail/ });

      await waitFor(() => {
        const calls = fetchCalls();
        const membersCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/projects\/PROJ\/members/)
        );
        expect(membersCall).toBeDefined();
      });
    });
  });
});

describe("Feature: Editable due date", () => {
  describe("Scenario: Due date is displayed and clickable", () => {
    it("Given the issue has due date '2026-03-15', then an edit button with the date should be visible", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const editBtn = within(panel).getByLabelText("Edit due date");
      expect(editBtn).toHaveTextContent("2026-03-15");
    });
  });

  describe("Scenario: Clicking due date shows a date input", () => {
    it("Given the detail panel is open, when clicking the due date, then a date input should appear pre-filled with the current value", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit due date"));

      const input = within(panel).getByLabelText("due date") as HTMLInputElement;
      expect(input).toBeInTheDocument();
      expect(input.type).toBe("date");
      expect(input.value).toBe("2026-03-15");
    });
  });

  describe("Scenario: Changing due date sends PATCH with duedate field", () => {
    it("Given the due date input is shown, when changing the date, then a PATCH request should be sent with the new duedate", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit due date"));

      const input = within(panel).getByLabelText("due date");
      fireEvent.change(input, { target: { value: "2026-04-01" } });

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.duedate).toBe("2026-04-01");
      });
    });
  });

  describe("Scenario: Clearing due date sends null duedate", () => {
    it("Given the due date input is shown and a date exists, when clicking the clear button, then a PATCH request should be sent with duedate=null", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Edit due date"));

      const clearBtn = within(panel).getByLabelText("Clear due date");
      await user.click(clearBtn);

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.duedate).toBeNull();
      });
    });
  });

  describe("Scenario: Issue with no due date shows dash", () => {
    it("Given the issue has no due date, then a dash should be displayed", async () => {
      const user = userEvent.setup();
      setupFetchMock({ issueDetail: { ...mockIssueDetail, dueDate: null } });

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      const editBtn = within(panel).getByLabelText("Edit due date");
      expect(editBtn).toHaveTextContent("—");
    });
  });

  describe("Scenario: Labels are displayed with remove buttons", () => {
    it("Given the issue has labels, then each label should have a remove button", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("frontend")).toBeInTheDocument();
      expect(within(panel).getByText("auth")).toBeInTheDocument();
      expect(within(panel).getByLabelText("Remove label frontend")).toBeInTheDocument();
      expect(within(panel).getByLabelText("Remove label auth")).toBeInTheDocument();
    });
  });

  describe("Scenario: Add label button is visible", () => {
    it("Given the issue detail is open, then a + button should be visible to add labels", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByLabelText("Add label")).toBeInTheDocument();
    });
  });

  describe("Scenario: Clicking + opens label input", () => {
    it("Given the user clicks the add label button, then a text input should appear", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Add label"));

      expect(within(panel).getByLabelText("Label input")).toBeInTheDocument();
    });
  });

  describe("Scenario: Remove a label sends PATCH with updated labels", () => {
    it("Given the user clicks remove on 'frontend', then PATCH should be called without that label", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Remove label frontend"));

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.labels).toEqual(["auth"]);
      });
    });
  });

  describe("Scenario: Add a new label by typing and pressing Enter", () => {
    it("Given the user types a new label and presses Enter, then PATCH should be called with the new label added", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Add label"));

      const input = within(panel).getByLabelText("Label input");
      await user.type(input, "new-label{Enter}");

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.labels).toEqual(["frontend", "auth", "new-label"]);
      });
    });
  });

  describe("Scenario: Label autocomplete shows suggestions", () => {
    it("Given the user types in the label input, then matching suggestions should appear", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Add label"));

      const input = within(panel).getByLabelText("Label input");
      await user.type(input, "back");

      await waitFor(() => {
        const listbox = within(panel).getByRole("listbox", { name: /Label suggestions/ });
        expect(within(listbox).getByText("backend")).toBeInTheDocument();
      });
    });
  });

  describe("Scenario: Selecting a suggestion adds the label", () => {
    it("Given suggestions are shown, when the user clicks one, then PATCH should be called with that label", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Add label"));

      const input = within(panel).getByLabelText("Label input");
      await user.type(input, "back");

      await waitFor(() => {
        expect(within(panel).getByRole("listbox", { name: /Label suggestions/ })).toBeInTheDocument();
      });

      await user.click(within(panel).getByText("backend"));

      await waitFor(() => {
        const calls = fetchCalls();
        const patchCall = calls.find(
          (c: unknown[]) => (c[0] as string).match(/\/api\/issues\/PROJ-1$/) && (c[1] as RequestInit)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const body = JSON.parse((patchCall![1] as RequestInit).body as string);
        expect(body.labels).toEqual(["frontend", "auth", "backend"]);
      });
    });
  });

  describe("Scenario: Issue with no labels shows None and add button", () => {
    it("Given the issue has no labels, then 'None' and the + button should be displayed", async () => {
      const user = userEvent.setup();
      setupFetchMock({ issueDetail: { ...mockIssueDetail, labels: [] } });

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      expect(within(panel).getByText("None")).toBeInTheDocument();
      expect(within(panel).getByLabelText("Add label")).toBeInTheDocument();
    });
  });

  describe("Scenario: Autocomplete excludes already-applied labels", () => {
    it("Given the issue has 'frontend' label, then 'frontend' should not appear in suggestions", async () => {
      const user = userEvent.setup();
      setupFetchMock();

      render(<App />, { wrapper: createWrapper() });

      const issueKey = await screen.findByText("PROJ-1");
      await user.click(issueKey.closest("tr")!);

      const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.click(within(panel).getByLabelText("Add label"));

      const input = within(panel).getByLabelText("Label input");
      await user.type(input, "front");

      await waitFor(() => {
        const listbox = within(panel).queryByRole("listbox", { name: /Label suggestions/ });
        if (listbox) {
          expect(within(listbox).queryByText("frontend")).not.toBeInTheDocument();
        }
      });
    });
  });
});

describe("Feature: Lossy edits are prevented", () => {
  describe("Scenario: Description with coloured text is edited in Jira instead", () => {
    it("Given the description uses a text colour mark, then there is no inline Edit button and an Edit in Jira hint is shown", async () => {
      const { panel } = await openIssuePanel({
        ...mockIssueDetail,
        descriptionAdf: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "red text", marks: [{ type: "textColor", attrs: { color: "#ff0000" } }] }] }] },
      });
      await within(panel).findByText("red text");
      expect(within(panel).queryByLabelText("Edit description")).not.toBeInTheDocument();
      expect(within(panel).getByText(/Edit in Jira/)).toBeInTheDocument();
    });
  });

  describe("Scenario: Mentions, images and lists survive an edit round-trip", () => {
    it("Given the description has a mention, an embedded image, a rule and a numbered list, when saved unchanged, then the PATCH body keeps them all", async () => {
      const original = {
        type: "doc",
        version: 1,
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Hi " }, { type: "mention", attrs: { id: "acc-1", text: "@Someone" } }] },
          { type: "mediaSingle", attrs: { layout: "center" }, content: [{ type: "media", attrs: { type: "file", id: "uuid-1", alt: "screenshot.png", collection: "" } }] },
          { type: "rule" },
          { type: "orderedList", attrs: { order: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "third" }] }] }] },
        ],
      };
      const { user, panel } = await openIssuePanel({ ...detailWithAttachments, descriptionAdf: original });

      await user.click(await within(panel).findByLabelText("Edit description"));
      expect(within(panel).getAllByTestId("preserved-adf").length).toBeGreaterThan(0);
      await user.click(within(panel).getByText("Save"));

      await waitFor(() => {
        const patch = fetchCalls().find(([url, init]) => url.match(/\/api\/issues\/PROJ-1$/) && init?.method === "PATCH");
        expect(patch).toBeDefined();
        const adf = JSON.parse(patch![1]!.body as string).description_adf;
        expect(adf.content[0].content[1]).toEqual({ type: "mention", attrs: { id: "acc-1", text: "@Someone" } });
        expect(adf.content[1]).toEqual(original.content[1]);
        expect(adf.content[2]).toEqual({ type: "rule" });
        expect(adf.content[3].attrs).toEqual({ order: 3 });
        expect(adf.content[3].content[0].content[0].content[0].text).toBe("third");
      });
    });
  });

  describe("Scenario: Unsafe link URLs are not rendered as links", () => {
    it("Given a javascript: link mark, then the text renders without an anchor", async () => {
      const { panel } = await openIssuePanel({
        ...mockIssueDetail,
        descriptionAdf: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "click me", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }] },
      });
      const text = await within(panel).findByText("click me");
      expect(text.closest("a")).toBeNull();
    });
  });
});

describe("Feature: Epic details in the issue panel", () => {
  const child = (key: string, category: string, statusName: string) => ({
    id: key, key, summary: `Child ${key}`, status: { id: "1", name: statusName, category },
    priority: { name: "Medium", iconUrl: "" }, assignee: null, type: { name: "Story", iconUrl: "" }, updated: "", parent: null,
  });

  function useEpicMock() {
    const inner = globalThis.fetch;
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      if (u.match(/\/api\/issues\/PROJ-1\/children/)) {
        return ok({ issues: [child("PROJ-7", "done", "Done"), child("PROJ-8", "indeterminate", "In Progress")], truncated: false, progress: { new: 0, indeterminate: 1, done: 1 } });
      }
      if (u.match(/\/api\/issues\/PROJ-1$/) && !init?.method) {
        return ok({
          ...mockIssueDetail,
          parent: { key: "ROAD-5", summary: "Big initiative", status: { name: "In Progress", category: "indeterminate" }, type: { name: "Initiative", iconUrl: "" } },
          links: [
            { id: "l1", relation: "blocks", issue: { key: "PROJ-20", summary: "Blocked thing", status: { name: "To Do", category: "new" }, type: { name: "Task", iconUrl: "" } } },
            { id: "l2", relation: "relates to", issue: { key: "PROJ-21", summary: "Related thing", status: { name: "Done", category: "done" }, type: { name: "Task", iconUrl: "" } } },
          ],
        });
      }
      return inner(url, init);
    }) as typeof fetch;
  }

  it("Given an issue with a parent, child issues and links, then all three are shown", async () => {
    useEpicMock();
    const { panel } = await openIssuePanel();

    expect(await within(panel).findByTestId("issue-parent")).toHaveTextContent("ROAD-5");
    const children = await within(panel).findByTestId("child-issues");
    expect(within(children).getByText("Child issues (2)")).toBeInTheDocument();
    expect(within(children).getByText("50% done")).toBeInTheDocument();
    expect(within(children).getAllByTestId("related-issue")).toHaveLength(2);

    const links = within(panel).getByTestId("linked-issues");
    expect(within(links).getByText("blocks")).toBeInTheDocument();
    expect(within(links).getByText("relates to")).toBeInTheDocument();
    expect(within(links).getByText("PROJ-20")).toBeInTheDocument();
  });

  it("Given I click a child issue, then the panel switches to that issue", async () => {
    useEpicMock();
    const { user, panel } = await openIssuePanel();

    const children = await within(panel).findByTestId("child-issues");
    await user.click(within(children).getByText("PROJ-8"));

    await waitFor(() => {
      expect(fetchCalls().some(([url]) => url.match(/\/api\/issues\/PROJ-8$/))).toBe(true);
    });
  });

  it("Given I click the parent, then the panel switches to the parent issue", async () => {
    useEpicMock();
    const { user, panel } = await openIssuePanel();

    await user.click(await within(panel).findByTestId("issue-parent"));

    await waitFor(() => {
      expect(fetchCalls().some(([url]) => url.match(/\/api\/issues\/ROAD-5$/))).toBe(true);
    });
  });
});

describe("Feature: Read-only, collapsible description", () => {
  describe("Scenario: Clicking the description does not edit it", () => {
    it("Given a description, when its text is clicked, then it stays read-only until Edit is used", async () => {
      const { user, panel } = await openIssuePanel();
      const description = await within(panel).findByTestId("description");
      await user.click(description);
      expect(within(panel).queryByLabelText("Rich text editor")).not.toBeInTheDocument();
      await user.click(within(panel).getByTitle("Edit description"));
      expect(within(panel).getByLabelText("Rich text editor")).toBeInTheDocument();
    });
  });

  describe("Scenario: Long descriptions are clamped", () => {
    it("Given a very tall description, then it is clamped with Show more / Show less", async () => {
      // jsdom has no layout: report a tall content box for the collapsible only.
      const spy = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-collapsible") ? 2000 : 0;
      });
      const { user, panel } = await openIssuePanel();
      const box = await within(panel).findByTestId("description-collapsible");
      expect(box).toHaveAttribute("data-clamped");
      await user.click(within(box).getByRole("button", { name: "Show more" }));
      expect(box).not.toHaveAttribute("data-clamped");
      await user.click(within(box).getByRole("button", { name: "Show less" }));
      expect(box).toHaveAttribute("data-clamped");
      spy.mockRestore();
    });

    it("Given a short description, then there is no Show more toggle", async () => {
      const { panel } = await openIssuePanel();
      const box = await within(panel).findByTestId("description-collapsible");
      expect(box).not.toHaveAttribute("data-clamped");
      expect(within(box).queryByRole("button", { name: /Show more/ })).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Jump to comments", () => {
    it("Given the panel is open, when Comments is clicked, then the comments section is scrolled into view", async () => {
      const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      const { user, panel } = await openIssuePanel();
      await user.click(await within(panel).findByTitle("Jump to comments"));
      expect(spy.mock.contexts.some((el) => (el as Element).getAttribute("data-testid") === "comments-section")).toBe(true);
      spy.mockRestore();
    });
  });
});

describe("Feature: Assignee search", () => {
  it("Given a name typed in the assignee picker, then Jira's assignable search is queried and its results offered", async () => {
    const base = fetchMock().getMockImplementation()!;
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      if (u.includes("/api/projects/PROJ/members") && u.includes("query=Huy")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([{ accountId: "h1", displayName: "Huy Nguyen Minh", avatarUrl: "", active: true }]) } as Response);
      }
      return base(url, init);
    });
    const { user, panel } = await openIssuePanel();
    await user.click(await within(panel).findByLabelText("Edit assignee"));
    // the open picker still names the current assignee even though it isn't among the results
    expect(within(panel).getByRole("button", { name: "assignee" })).toHaveTextContent("Alice Martin");
    await user.type(within(panel).getByLabelText("Search options"), "Huy");
    const listbox = within(panel).getByRole("listbox");
    expect(await within(listbox).findByRole("option", { name: "Huy Nguyen Minh" })).toBeInTheDocument();
    expect(fetchCalls().some(([u]) => u.includes("/api/projects/PROJ/members?") && u.includes("query=Huy"))).toBe(true);
  });
});

describe("Feature: Assign to me", () => {
  it("Given the assignee picker opens, then 'Assign to me' leads the list and picks the current user", async () => {
    const { user, panel } = await openIssuePanel();
    await user.click(await within(panel).findByLabelText("Edit assignee"));
    const listbox = within(panel).getByRole("listbox");
    const options = await within(listbox).findAllByRole("option");
    await waitFor(() => expect(within(listbox).getAllByRole("option")[1]).toHaveTextContent("Assign to me"));
    expect(options[0]).toHaveTextContent("Unassigned");
    // not listed twice
    expect(within(listbox).queryByRole("option", { name: "Dana Lee" })).not.toBeInTheDocument();

    await user.click(within(listbox).getByRole("option", { name: "Assign to me" }));
    await waitFor(() => {
      const patch = fetchCalls().find(([u, init]) => u.endsWith("/api/issues/PROJ-1") && init?.method === "PATCH");
      expect(JSON.parse(patch![1]!.body as string).assignee).toBe("me-1");
    });
  });

  it("Given a search is typed, then 'Assign to me' gives way to the results", async () => {
    const { user, panel } = await openIssuePanel();
    await user.click(await within(panel).findByLabelText("Edit assignee"));
    await within(within(panel).getByRole("listbox")).findByRole("option", { name: "Assign to me" });
    await user.type(within(panel).getByLabelText("Search options"), "a");
    expect(within(within(panel).getByRole("listbox")).queryByRole("option", { name: "Assign to me" })).not.toBeInTheDocument();
  });
});

describe("Feature: Issue context in the panel (like Home's rows)", () => {
  const link = (text: string, href: string) => ({ type: "text", text, marks: [{ type: "link", attrs: { href } }] });
  const botComment = {
    id: "c9", author: { accountId: "bot", displayName: "Automation Bot", avatarUrl: "" }, updateAuthor: null,
    created: "2026-11-30T08:00:00.000+0000", updated: null, visibility: null, jsdPublic: true, parentId: null,
    bodyAdf: { type: "doc", content: [
      { type: "heading", content: [{ type: "text", text: "✅ Automated implementation complete" }] },
      { type: "paragraph", content: [link("Run #501", "https://agents.example/runs/501")] },
      { type: "paragraph", content: [link("PR #1235 (frontend)", "https://github.com/acme/frontend/pull/1235")] },
    ] },
  };

  function mockContext() {
    setupFetchMock({ issueDetail: { ...mockIssueDetail, dueDate: "2020-01-01" } });
    const base = fetchMock().getMockImplementation()!;
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const json = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      if (/\/api\/issues\/PROJ-1\/comments/.test(u) && (!init?.method || init.method === "GET")) return json({ comments: [botComment], total: 1, startAt: 0 });
      if (u.includes("/api/issues/activity?")) {
        return json({ "10001": {
          since: new Date(Date.now() - 5 * 86_400_000).toISOString(),
          people: [{ accountId: "q", displayName: "Riley Chen", avatarUrl: "" }, { accountId: "bot", displayName: "Automation Bot", avatarUrl: "" }],
        } });
      }
      return base(url, init);
    });
  }

  it("Given agent runs are off (the default), then the panel shows no agent-runs card", async () => {
    mockContext();
    const { panel } = await openIssuePanel();
    await within(panel).findByTestId("since-chip");
    expect(within(panel).queryByTestId("agent-run-card")).not.toBeInTheDocument();
  });

  it("Given agent runs are turned on and reported on the issue, then the panel shows the step, run and PR links", async () => {
    localStorage.setItem(AGENT_RUNS_KEY, "true");
    mockContext();
    const { panel } = await openIssuePanel();
    const card = await within(panel).findByTestId("agent-run-card");
    expect(within(card).getByTestId("agent-run-chip")).toHaveTextContent("PR ready");
    expect(within(card).getByRole("link", { name: /Run #501/ })).toHaveAttribute("href", "https://agents.example/runs/501");
    expect(within(within(card).getByTestId("agent-run-prs")).getByRole("link", { name: /PR #1235.*frontend/ }))
      .toHaveAttribute("href", "https://github.com/acme/frontend/pull/1235");
  });

  it("Given activity and a past due date, then the panel shows days in status, who worked on it, and Overdue", async () => {
    mockContext();
    const { panel } = await openIssuePanel();
    expect(await within(panel).findByTestId("since-chip")).toHaveTextContent("5d in status");
    expect(within(panel).getByText("Worked on by")).toBeInTheDocument();
    expect(within(panel).getByText("Riley Chen, Automation Bot")).toBeInTheDocument();
    expect(within(panel).getByTestId("due-chip")).toHaveTextContent(/^Overdue \d+d$/);
    const calls = fetchCalls().filter(([u]) => String(u).includes("/api/issues/activity?"));
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toContain("ids=10001");
  });
});
