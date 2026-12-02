import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { mockIssueDetail } from "../../test/fixtures";
import { setupFetchMock } from "../../test/fetchMock";
import { createWrapper, fetchCalls, fetchMock, openIssuePanel } from "../../test/utils";

const SITE = "https://test.atlassian.net";

const summary = (id: string, title: string) => ({
  id,
  title,
  space: { key: "ENG", name: "Engineering" },
  excerpt: `about ${title}`,
  lastModified: "2026-11-29T10:00:00.000Z",
  url: `${SITE}/wiki/spaces/ENG/pages/${id}`,
});

const doc = (...content: object[]) => ({ type: "doc", version: 1, content });
const para = (...content: object[]) => ({ type: "paragraph", content });

const PAGE = {
  id: "42",
  title: "Chat design",
  space: { key: "ENG", name: "Engineering" },
  spaceId: "7",
  homepageId: "1",
  ancestors: [{ id: "1", type: "page" }, { id: "9", type: "folder" }],
  createdAt: "2026-11-01T00:00:00Z",
  version: { number: 3, createdAt: "2026-11-20T00:00:00Z", author: { accountId: "a", displayName: "Alice Martin", avatarUrl: "" } },
  url: `${SITE}/wiki/spaces/ENG/pages/42/Chat+design`,
  adf: doc(
    para({ type: "text", text: "Tracks " }, { type: "inlineCard", attrs: { url: `${SITE}/browse/PROJ-1` } }),
    // Text with inline comments on it: one open, one resolved.
    para(
      { type: "text", text: "The approval flow", marks: [{ type: "annotation", attrs: { id: "m-open", annotationType: "inlineComment" } }] },
      { type: "text", text: " and " },
      { type: "text", text: "teh design", marks: [{ type: "annotation", attrs: { id: "m-done", annotationType: "inlineComment" } }] },
    ),
    { type: "extension", attrs: { extensionKey: "toc" } },
    { type: "mediaSingle", content: [{ type: "media", attrs: { id: "uuid-9", type: "file", collection: "contentId-42" } }] },
  ),
  attachments: [
    { id: "att9", filename: "diagram.png", mimeType: "image/png", size: 1234, created: null, author: null, hasThumbnail: false, mediaId: "uuid-9", url: "/api/confluence/pages/42/attachments/att9" },
  ],
};

const alice = { accountId: "a", displayName: "Alice Martin", avatarUrl: "" };
const bob = { accountId: "b", displayName: "Bob Chen", avatarUrl: "" };
const COMMENTS = {
  footer: [{ id: "f1", author: alice, created: "2026-11-02T00:00:00Z", adf: doc(para({ type: "text", text: "Looks good" })), replies: [
    { id: "r1", author: bob, created: "2026-11-03T00:00:00Z", adf: doc(para({ type: "text", text: "Thanks!" })) },
  ] }],
  inline: [{ id: "i1", author: bob, created: "2026-11-04T00:00:00Z", adf: doc(para({ type: "text", text: "typo here" })), selection: "teh design", markerRef: "m-done", resolved: true, replies: [] },
    { id: "i2", author: alice, created: "2026-11-05T00:00:00Z", adf: doc(para({ type: "text", text: "Who approves?" })), selection: "The approval flow", markerRef: "m-open", resolved: false, replies: [] }],
};

/** Confluence endpoints on top of the default mock; `recent` pages split by `start`. */
function mockConfluence(recent = [[summary("42", "Chat design"), summary("43", "Runbook")]]) {
  const base = fetchMock().getMockImplementation()!;
  globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(typeof url === "string" ? url : url.toString(), "http://x");
    const json = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
    if (u.pathname === "/api/confluence/recent") {
      const i = Number(u.searchParams.get("start")) ? 1 : 0;
      return json({ results: recent[i] ?? [], nextStart: i + 1 < recent.length ? 25 : null });
    }
    if (u.pathname === "/api/confluence/search") {
      return json({ results: [summary("77", `Found ${u.searchParams.get("q")}`)], nextStart: null });
    }
    if (u.pathname === "/api/confluence/tree/page/1") {
      return json({ items: [{ id: "9", type: "folder", title: "Sprint Planning" }, { id: "6", type: "page", title: "Decision log" }], nextCursor: null });
    }
    if (u.pathname === "/api/confluence/tree/folder/9") {
      return json({ items: [{ id: "41", type: "page", title: "Older retro" }, { id: "42", type: "page", title: "Chat design" }], nextCursor: null });
    }
    if (u.pathname.startsWith("/api/confluence/tree/")) return json({ items: [], nextCursor: null });
    if (u.pathname === "/api/confluence/pages/42/comments") return json(COMMENTS);
    if (u.pathname.endsWith("/comments")) return json({ footer: [], inline: [] });
    if (u.pathname === "/api/confluence/pages/42") return json(PAGE);
    if (u.pathname.startsWith("/api/confluence/pages/")) {
      return json({ ...PAGE, id: u.pathname.split("/").pop(), title: "Other page", adf: doc(para({ type: "text", text: "other" })), attachments: [] });
    }
    if (u.pathname === "/api/issues/PROJ-1/confluence") {
      return json([{ id: "1", pageId: "42", title: "Chat design", url: `${SITE}/wiki/pages/viewpage.action?pageId=42` }]);
    }
    return base(url, init);
  });
}

async function openConfluence() {
  const user = userEvent.setup();
  render(<App />, { wrapper: createWrapper() });
  await screen.findByText("PROJ-1");
  await user.click(screen.getByRole("tab", { name: /Confluence/ }));
  const list = await screen.findByTestId("confluence-list");
  return { user, list };
}

describe("Feature: Confluence (read-only)", () => {
  describe("Scenario: Recently viewed pages and reading one", () => {
    it("Given recently viewed pages, when one is picked, then it opens with its space, editor and content, and the URL names it", async () => {
      mockConfluence();
      const { user, list } = await openConfluence();
      const items = await within(list).findAllByTestId("confluence-page-item");
      expect(items).toHaveLength(2);
      expect(items[0]).toHaveTextContent("Chat design");
      expect(items[0]).toHaveTextContent("Engineering");

      await user.click(items[0]);
      const page = await screen.findByTestId("confluence-page");
      expect(within(page).getByRole("heading", { name: "Chat design" })).toBeInTheDocument();
      expect(page).toHaveTextContent("Updated by Alice Martin");
      expect(within(page).getByRole("link", { name: /Open in Confluence/ })).toHaveAttribute("href", PAGE.url);
      expect(window.location.pathname + window.location.search).toBe("/confluence?page=42");
    });

    it("Given a page is open, then the breadcrumb shows Confluence, its space and title (not the Jira project), and Confluence goes back to the list", async () => {
      localStorage.setItem("jira-ui-project", JSON.stringify("PROJ"));
      mockConfluence();
      const { user, list } = await openConfluence();
      await user.click((await within(list).findAllByTestId("confluence-page-item"))[0]);
      await screen.findByTestId("confluence-page");

      const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
      await waitFor(() => expect(crumbs).toHaveTextContent("Home/Confluence/Engineering/Chat design"));
      expect(crumbs).not.toHaveTextContent("PROJ");

      await user.click(within(crumbs).getByRole("button", { name: "Confluence" }));
      await waitFor(() => expect(window.location.search).not.toContain("page="));
      expect(screen.queryByTestId("confluence-page")).not.toBeInTheDocument();
    });

    it("Given a page with a macro, a Jira smart link and an image, then they render as a placeholder, the issue key and the proxied image", async () => {
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      render(<App />, { wrapper: createWrapper() });
      const page = await screen.findByTestId("confluence-page");
      expect(within(page).getByTestId("adf-macro")).toHaveTextContent("toc macro");
      expect(within(page).getByTestId("adf-card")).toHaveTextContent("PROJ-1");
      const img = within(page).getByRole("img", { name: "diagram.png" });
      expect(img).toHaveAttribute("src", "/api/confluence/pages/42/attachments/att9");

      await userEvent.setup().click(img);
      const viewer = await screen.findByTestId("attachment-viewer");
      expect(within(viewer).getAllByRole("link", { name: /Download/ })[0]).toHaveAttribute("href", "/api/confluence/pages/42/attachments/att9?download=1");
    });
  });

  describe("Scenario: Search and lazy loading", () => {
    it("Given a query, then results come from search", async () => {
      mockConfluence();
      const { user, list } = await openConfluence();
      await within(list).findAllByTestId("confluence-page-item");
      await user.type(screen.getByLabelText("Search Confluence"), "chat");
      expect(await within(list).findByText("Found chat")).toBeInTheDocument();
      expect(fetchCalls().some(([u]) => u.includes("/api/confluence/search?") && u.includes("q=chat"))).toBe(true);
    });

    it("Given more recent pages, then the next page loads with its offset and the list ends with a marker", async () => {
      mockConfluence([[summary("42", "Chat design")], [summary("50", "Older page")]]);
      const { user, list } = await openConfluence();
      await within(list).findByText("Chat design");
      expect(within(list).queryByTestId("confluence-list-end")).not.toBeInTheDocument();
      await user.click(within(list).getByRole("button", { name: "Load more" }));
      expect(await within(list).findByText("Older page")).toBeInTheDocument();
      expect(fetchCalls().some(([u]) => u.includes("/api/confluence/recent?start=25"))).toBe(true);
      expect(within(list).getByTestId("confluence-list-end")).toBeInTheDocument();
    });
  });

  describe("Scenario: Moving between Jira and Confluence", () => {
    it("Given a page links an issue, when the card is clicked, then the issue panel opens in-app", async () => {
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      render(<App />, { wrapper: createWrapper() });
      const page = await screen.findByTestId("confluence-page");
      await userEvent.setup().click(within(page).getByTestId("adf-card"));
      expect(await screen.findByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument();
      expect(new URLSearchParams(window.location.search).get("issue")).toBe("PROJ-1");
    });

    it("Given an issue description links a Confluence page, when clicked, then the page opens in-app and Back returns to the issue", async () => {
      setupFetchMock({
        issueDetail: {
          ...mockIssueDetail,
          descriptionAdf: doc(para({ type: "text", text: "spec", marks: [{ type: "link", attrs: { href: `${SITE}/wiki/spaces/ENG/pages/42/Chat+design` } }] })),
        },
      });
      mockConfluence();
      const { user, panel } = await openIssuePanel();
      await user.click(within(panel).getByRole("link", { name: "spec" }));
      expect(await screen.findByTestId("confluence-page")).toHaveTextContent("Chat design");
      expect(screen.queryByRole("dialog", { name: /Issue detail/ })).not.toBeInTheDocument();

      window.history.back();
      await waitFor(() => expect(screen.getByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument());
    });

    it("Given the issue has linked Confluence pages, then they are listed and open in-app", async () => {
      mockConfluence();
      const { user, panel } = await openIssuePanel();
      const links = await within(panel).findByTestId("confluence-links");
      await user.click(within(links).getByText("Chat design"));
      expect(await screen.findByTestId("confluence-page")).toBeInTheDocument();
      expect(new URLSearchParams(window.location.search).get("page")).toBe("42");
    });

    it("Given a modified click on an internal link, then the browser handles it (new tab)", async () => {
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      render(<App />, { wrapper: createWrapper() });
      const card = within(await screen.findByTestId("confluence-page")).getByTestId("adf-card");
      card.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
      expect(screen.queryByRole("dialog", { name: /Issue detail/ })).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Pages opened in Taskara count as recently viewed", () => {
    it("Given a page is opened, then it moves to the top of Recent without refetching the list", async () => {
      const user = userEvent.setup();
      mockConfluence();
      window.history.replaceState(null, "", "/confluence");
      render(<App />, { wrapper: createWrapper() });
      const items = () => screen.getAllByTestId("confluence-page-item").map((el) => el.textContent);
      await waitFor(() => expect(items()[0]).toContain("Chat design"));

      await user.click(screen.getAllByTestId("confluence-page-item")[1]); // Runbook (43)
      await screen.findByRole("heading", { name: "Other page" });
      await waitFor(() => expect(items()[0]).toContain("Other page"));
      expect(items().filter((t) => t?.includes("Chat design"))).toHaveLength(1);
      expect(fetchCalls().filter(([u]) => String(u).includes("/api/confluence/recent"))).toHaveLength(1);
    });
  });

  describe("Scenario: Page comments (read-only)", () => {
    it("Given footer and inline comments, then threads, replies, the quoted selection and resolution are shown", async () => {
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      render(<App />, { wrapper: createWrapper() });
      const section = await screen.findByTestId("confluence-comments");
      await within(section).findByText("Looks good");
      expect(within(section).getByText("Comments (2)")).toBeInTheDocument();
      expect(within(section).getByText("Thanks!")).toBeInTheDocument();
      const inline = within(section).getByTestId("confluence-inline-comments");
      expect(inline).toHaveTextContent("teh design");
      expect(inline).toHaveTextContent("Resolved");
      expect(within(section).queryByRole("button", { name: /reply|edit|delete/i })).not.toBeInTheDocument(); // read-only (copy link is fine)
    });

    it("Given Taskara opened from a push on ?page=…&comment=…, then that reply is scrolled to and highlighted", async () => {
      const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42&comment=r1");
      render(<App />, { wrapper: createWrapper() });
      const section = await screen.findByTestId("confluence-comments");
      await waitFor(() => {
        const highlighted = section.querySelector("[data-highlighted]");
        expect(highlighted).toHaveTextContent("Thanks!");
      });
      await waitFor(() => expect(spy.mock.contexts.some((el) => (el as Element).id === "cf-comment-r1")).toBe(true));
      spy.mockRestore();
    });

    it("Given an open inline comment, then its text is highlighted in the page and each jumps to the other", async () => {
      const user = userEvent.setup();
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      render(<App />, { wrapper: createWrapper() });
      const section = await screen.findByTestId("confluence-comments");
      await within(section).findByText("Who approves?");

      // open → highlighted and clickable; resolved → plain text
      const anchor = await waitFor(() => {
        const el = document.querySelector('[data-annotation="m-open"]');
        expect(el).not.toBeNull();
        return el as HTMLElement;
      });
      expect(anchor).toHaveTextContent("The approval flow");
      expect(document.querySelector('[data-annotation="m-done"]')).toBeNull();

      await user.click(anchor); // text → its comment
      await waitFor(() => expect(section.querySelector("[data-highlighted]")).toHaveTextContent("Who approves?"));

      const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      await user.click(within(section).getByTestId("show-in-page")); // comment → its text
      expect(scrolled.mock.contexts).toContain(anchor);
      expect(within(section).getAllByTestId("show-in-page")).toHaveLength(1); // the resolved one has no jump
    });

    it("Given a comment, when Copy link is clicked, then the Confluence page link focused on it is copied", async () => {
      const user = userEvent.setup(); // provides the clipboard
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      render(<App />, { wrapper: createWrapper() });
      const section = await screen.findByTestId("confluence-comments");
      const card = (await within(section).findByText("Looks good")).closest("[data-testid='confluence-comment-card']") as HTMLElement;
      await user.click(within(card).getByLabelText("Copy link to comment"));
      expect(await navigator.clipboard.readText()).toBe(`${SITE}/wiki/spaces/ENG/pages/42/Chat+design?focusedCommentId=f1#comment-f1`);
    });

    it("Given a page without comments, then it says so", async () => {
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=43");
      render(<App />, { wrapper: createWrapper() });
      expect(await screen.findByTestId("confluence-no-comments")).toBeInTheDocument();
    });
  });

  describe("Scenario: Folding the page list", () => {
    it("Given a page is open, when the list is hidden, then it stays hidden after a reload until shown again", async () => {
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      const { unmount } = render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();
      await screen.findByTestId("confluence-page");
      expect(screen.getByTestId("confluence-sidebar").className).toContain("md:flex");

      await user.click(screen.getByRole("button", { name: "Hide page list" }));
      expect(screen.getByTestId("confluence-sidebar").className).toContain("md:hidden");
      expect(JSON.parse(localStorage.getItem("jira-ui-confluence-list-open")!)).toBe(false);

      unmount();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByTestId("confluence-page");
      expect(screen.getByTestId("confluence-sidebar").className).toContain("md:hidden");
      await user.click(screen.getByRole("button", { name: "Show page list" }));
      expect(screen.getByTestId("confluence-sidebar").className).toContain("md:flex");
    });
  });

  describe("Scenario: Space tree", () => {
    it("Given no page is open, then the Space tree tab is unavailable", async () => {
      mockConfluence();
      await openConfluence();
      expect(screen.getByRole("tab", { name: "Space tree" })).toBeDisabled();
    });

    it("Given a page is open, when Space tree is chosen, then the path to it is expanded and it is highlighted", async () => {
      mockConfluence();
      window.history.replaceState(null, "", "/confluence?page=42");
      render(<App />, { wrapper: createWrapper() });
      const user = userEvent.setup();
      await screen.findByTestId("confluence-page");
      await user.click(screen.getByRole("tab", { name: "Space tree" }));

      const tree = await screen.findByTestId("confluence-tree");
      expect(within(tree).getByTitle("Space home")).toHaveTextContent("Engineering");
      expect(await within(tree).findByText("Sprint Planning")).toBeInTheDocument();
      expect(within(tree).getByText("Decision log")).toBeInTheDocument();
      // folder on the path is open, the current page is selected
      const current = (await within(tree).findByText("Chat design")).closest('[role="treeitem"]')!;
      expect(current).toHaveAttribute("aria-selected", "true");
      expect(within(tree).getByText("Older retro")).toBeInTheDocument();
      expect(JSON.parse(localStorage.getItem("jira-ui-confluence-sidebar")!)).toBe("tree");

      // collapse the folder, then open another page from the tree
      await user.click(within(tree).getByRole("button", { name: "Collapse Sprint Planning" }));
      expect(within(tree).queryByText("Older retro")).not.toBeInTheDocument();
      await user.click(within(tree).getByText("Decision log"));
      await waitFor(() => expect(new URLSearchParams(window.location.search).get("page")).toBe("6"));
      // switching pages keeps the same tree (no flip to Recent, no rebuild) and highlights the new page
      expect(screen.getByTestId("confluence-tree")).toBe(tree);
      expect(screen.getByRole("tab", { name: "Space tree" })).toHaveAttribute("aria-selected", "true");
      await waitFor(() => expect(within(tree).getByText("Decision log").closest('[role="treeitem"]')).toHaveAttribute("aria-selected", "true"));
    });
  });
});
