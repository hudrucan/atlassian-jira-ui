import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { detailWithAttachments, mockMyself } from "../../test/fixtures";
import { fetchCalls, openIssuePanel } from "../../test/utils";

describe("Feature: Issue comments", () => {
  describe("Scenario: Comments are listed newest first", () => {
    it("Given the issue has two comments, then both render with author, body and total count", async () => {
      const { panel } = await openIssuePanel();

      const section = await within(panel).findByTestId("comments-section");
      expect(within(section).getByText("Comments (2)")).toBeInTheDocument();
      const comments = await within(section).findAllByTestId("comment");
      expect(comments).toHaveLength(2);
      expect(within(comments[0]).getByText("Dana Lee")).toBeInTheDocument();
      expect(within(comments[0]).getByText("My own plain comment")).toBeInTheDocument();
      expect(within(comments[0]).getByText("(edited)")).toBeInTheDocument();
      expect(within(comments[1]).getByText("Evan Park")).toBeInTheDocument();
      expect(within(comments[1]).queryByText("(edited)")).not.toBeInTheDocument();

      const call = fetchCalls().find(([url]) => url.includes("/api/issues/PROJ-1/comments"));
      expect(call![0]).toContain("start_at=0");
    });
  });

  describe("Scenario: Copy a comment's link", () => {
    it("Given a comment, when Copy link is clicked, then its Jira link (focused on that comment) is copied", async () => {
      const { user, panel } = await openIssuePanel(); // user-event provides the clipboard
      const [first] = await within(panel).findAllByTestId("comment");
      await waitFor(() => expect(within(first).getByLabelText("Copy link to comment")).toBeInTheDocument());
      await user.click(within(first).getByLabelText("Copy link to comment"));
      expect(await navigator.clipboard.readText()).toMatch(/^https:\/\/test\.atlassian\.net\/browse\/PROJ-1\?focusedCommentId=\w+$/);
      expect(within(first).getByLabelText("Link copied")).toBeInTheDocument();
    });
  });

  describe("Scenario: Long comments fold like the description", () => {
    it("Given a very tall comment, then it is clamped behind Show more, and a short one is not", async () => {
      // jsdom has no layout: the first comment's body is tall, the rest are short.
      const spy = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-collapsible") && this.textContent?.includes("My own plain comment") ? 2000 : 0;
      });
      const { user, panel } = await openIssuePanel();
      const [tall, short] = await within(panel).findAllByTestId("comment-collapsible");
      expect(tall).toHaveAttribute("data-clamped");
      expect(short).not.toHaveAttribute("data-clamped");
      await user.click(within(tall).getByRole("button", { name: "Show more" }));
      expect(tall).not.toHaveAttribute("data-clamped");
      spy.mockRestore();
    });
  });

  describe("Scenario: Mentions render as chips", () => {
    it("Given a comment mentions a user, then the mention text is shown as a mention chip", async () => {
      const { panel } = await openIssuePanel();
      const comments = await within(panel).findAllByTestId("comment");
      expect(within(comments[1]).getByTestId("adf-mention")).toHaveTextContent("@Dana Lee");
      // Dana Lee is the signed-in account: the mention of me stands out
      await waitFor(() => expect(within(comments[1]).getByTestId("adf-mention")).toHaveAttribute("data-self"));
    });
  });

  describe("Scenario: Embedded images resolve to issue attachments", () => {
    it("Given a comment embeds screenshot.png and the issue has that attachment, then the image is shown from the proxy", async () => {
      const { panel } = await openIssuePanel(detailWithAttachments);
      const comments = await within(panel).findAllByTestId("comment");
      const img = within(comments[1]).getByAltText("screenshot.png");
      expect(img).toHaveAttribute("src", "/api/attachments/901/content");
    });

    it("Given the embedded file is not an issue attachment, then a placeholder is shown instead", async () => {
      const { panel } = await openIssuePanel();
      const comments = await within(panel).findAllByTestId("comment");
      expect(within(comments[1]).getByTestId("adf-media-missing")).toHaveTextContent("screenshot.png");
    });
  });

  describe("Scenario: Only my own comments can be edited or deleted", () => {
    it("Given one comment is mine and one is not, then Edit/Delete appear only on mine", async () => {
      const { panel } = await openIssuePanel();
      const comments = await within(panel).findAllByTestId("comment");
      await waitFor(() => expect(within(comments[0]).getByLabelText("Edit comment")).toBeInTheDocument());
      expect(within(comments[0]).getByLabelText("Delete comment")).toBeInTheDocument();
      expect(within(comments[1]).queryByLabelText("Edit comment")).not.toBeInTheDocument();
      expect(within(comments[1]).queryByLabelText("Delete comment")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Editing my comment sends a PUT with ADF", () => {
    it("Given I edit my comment, when clicking Save, then PUT /comments/:id is sent with the ADF body", async () => {
      const { user, panel } = await openIssuePanel();
      const comments = await within(panel).findAllByTestId("comment");
      await user.click(await within(comments[0]).findByLabelText("Edit comment"));
      expect(await within(comments[0]).findByLabelText("Rich text editor")).toBeInTheDocument();
      await user.click(within(comments[0]).getByText("Save"));

      await waitFor(() => {
        const put = fetchCalls().find(([url, init]) => url.endsWith("/api/issues/PROJ-1/comments/c2") && init?.method === "PUT");
        expect(put).toBeDefined();
        const body = JSON.parse(put![1]!.body as string);
        expect(body.body_adf.type).toBe("doc");
        expect(body.body_adf.content[0].content[0].text).toBe("My own plain comment");
      });
    });
  });

  describe("Scenario: Deleting my comment asks for confirmation", () => {
    it("Given I click Delete and confirm, then DELETE /comments/:id is sent", async () => {
      const { user, panel } = await openIssuePanel();
      const comments = await within(panel).findAllByTestId("comment");
      await user.click(await within(comments[0]).findByLabelText("Delete comment"));
      await user.click(within(screen.getByTestId("confirm-dialog")).getByTestId("confirm-action"));

      await waitFor(() => {
        const del = fetchCalls().find(([url, init]) => url.endsWith("/api/issues/PROJ-1/comments/c2") && init?.method === "DELETE");
        expect(del).toBeDefined();
      });
    });

    it("Given the delete dialog is open, when pressing Escape, then only the dialog closes and the issue panel stays open", async () => {
      const { user, panel } = await openIssuePanel();
      const comments = await within(panel).findAllByTestId("comment");
      await user.click(await within(comments[0]).findByLabelText("Delete comment"));
      expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();

      await user.keyboard("{Escape}");

      expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument();
      expect(fetchCalls().some(([, init]) => init?.method === "DELETE")).toBe(false);
    });
  });

  describe("Scenario: Blank comments are not sent", () => {
    it("Given the comment editor is empty, when clicking Comment, then no POST is sent", async () => {
      const { user, panel } = await openIssuePanel();
      await user.click(await within(panel).findByTestId("add-comment"));
      expect(within(panel).getByLabelText("Rich text editor")).toBeInTheDocument();
      await user.click(within(panel).getByText("Comment"));

      expect(fetchCalls().some(([url, init]) => url.includes("/comments") && init?.method === "POST")).toBe(false);
      expect(within(panel).getByLabelText("Rich text editor")).toBeInTheDocument();
    });
  });
});

describe("Feature: Threaded comment replies", () => {
  const doc = (text: string) => ({ type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  const evan = { accountId: "other-9", displayName: "Evan Park", avatarUrl: "" };
  const base = { updateAuthor: null, visibility: null, jsdPublic: true };
  const threadPage = {
    comments: [
      // newest first, as the API returns them
      { ...base, id: "r2", parentId: "root", author: evan, bodyAdf: doc("Second reply"), created: "2026-03-09T12:00:00.000Z", updated: "2026-03-09T12:00:00.000Z" },
      { ...base, id: "r1", parentId: "root", author: mockMyself, bodyAdf: doc("First reply"), created: "2026-03-09T11:00:00.000Z", updated: "2026-03-09T11:00:00.000Z" },
      { ...base, id: "orphan", parentId: "not-loaded", author: evan, bodyAdf: doc("Reply to an older comment"), created: "2026-03-09T10:30:00.000Z", updated: "2026-03-09T10:30:00.000Z" },
      { ...base, id: "root", parentId: null, author: evan, bodyAdf: doc("Root comment"), created: "2026-03-09T10:00:00.000Z", updated: "2026-03-09T10:00:00.000Z" },
    ],
    total: 4,
    startAt: 0,
  };

  function useThreadMock(postResponse: object = { id: "new", parentId: "root", threaded: true }) {
    const inner = globalThis.fetch;
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      if (u.match(/\/api\/issues\/PROJ-1\/comments/)) {
        const body = init?.method === "POST" ? postResponse : threadPage;
        return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      }
      return inner(url, init);
    }) as typeof fetch;
  }

  it("Given replies to a root comment, then they render nested under it, oldest first", async () => {
    useThreadMock();
    const { panel } = await openIssuePanel();

    const threads = await within(panel).findAllByTestId("comment-thread");
    const rootThread = threads.find((t) => within(t).queryByText("Root comment"))!;
    const replies = within(rootThread).getByTestId("comment-replies");
    const texts = within(replies).getAllByTestId("comment").map((c) => c.textContent);
    expect(texts[0]).toContain("First reply");
    expect(texts[1]).toContain("Second reply");
    // replies are not shown again at top level
    expect(threads.filter((t) => within(t).queryByText("First reply"))).toHaveLength(1);
  });

  it("Given more than two replies, then only the newest two show until 'Show N more replies' is clicked", async () => {
    const extra = [3, 4].map((n) => ({ ...base, id: `r${n}`, parentId: "root", author: evan, bodyAdf: doc(`Reply ${n}`), created: `2026-03-09T1${n + 2}:00:00.000Z`, updated: `2026-03-09T1${n + 2}:00:00.000Z` }));
    const saved = threadPage.comments;
    threadPage.comments = [...extra.reverse(), ...saved];
    try {
      useThreadMock();
      const { user, panel } = await openIssuePanel();
      const threads = await within(panel).findAllByTestId("comment-thread");
      const rootThread = threads.find((t) => within(t).queryByText("Root comment"))!;
      const replies = within(rootThread).getByTestId("comment-replies");
      const texts = () => within(replies).getAllByTestId("comment").map((c) => c.textContent);
      expect(texts()).toHaveLength(2);
      expect(texts()[0]).toContain("Reply 3");
      expect(texts()[1]).toContain("Reply 4");
      expect(within(replies).getAllByTestId("comment").every((c) => c.dataset.reply)).toBe(true); // unframed reply rows

      await user.click(within(replies).getByRole("button", { name: /Show 2 more replies/ }));
      expect(texts()).toHaveLength(4);
      expect(texts()[0]).toContain("First reply");
      expect(within(replies).queryByTestId("show-more-replies")).not.toBeInTheDocument();
    } finally {
      threadPage.comments = saved;
    }
  });

  it("Given a reply whose root is not loaded, then it shows on its own marked as a reply", async () => {
    useThreadMock();
    const { panel } = await openIssuePanel();

    const threads = await within(panel).findAllByTestId("comment-thread");
    const orphan = threads.find((t) => within(t).queryByText("Reply to an older comment"))!;
    expect(within(orphan).getByText("↳ reply")).toBeInTheDocument();
  });

  it("Given I reply to someone's reply, then the composer opens under the thread pre-filled with a mention and posts parent_id = thread root", async () => {
    useThreadMock();
    const { user, panel } = await openIssuePanel();

    const threads = await within(panel).findAllByTestId("comment-thread");
    const rootThread = threads.find((t) => within(t).queryByText("Root comment"))!;
    const secondReply = within(rootThread).getAllByTestId("comment").find((c) => within(c).queryByText("Second reply"))!;
    await user.click(within(secondReply).getByLabelText("Reply to comment"));

    const composer = within(rootThread).getByTestId("reply-composer");
    expect(within(composer).getByText("@Evan Park")).toBeInTheDocument();
    await user.click(within(composer).getByText("Reply"));

    await waitFor(() => {
      const post = fetchCalls().find(([url, init]) => url.endsWith("/api/issues/PROJ-1/comments") && init?.method === "POST");
      expect(post).toBeDefined();
      const body = JSON.parse(post![1]!.body as string);
      expect(body.parent_id).toBe("root");
      expect(body.body_adf.content[0].content[0]).toEqual({ type: "mention", attrs: { id: "other-9", text: "@Evan Park" } });
    });
  });

  it("Given Jira ignores the thread link, then the user is told the reply became a regular comment", async () => {
    useThreadMock({ id: "new", parentId: null, threaded: false });
    const { user, panel } = await openIssuePanel();

    const threads = await within(panel).findAllByTestId("comment-thread");
    const rootThread = threads.find((t) => within(t).queryByText("Root comment"))!;
    const rootCard = within(rootThread).getAllByTestId("comment")[0];
    await user.click(within(rootCard).getByLabelText("Reply to comment"));
    const composer = within(rootThread).getByTestId("reply-composer");
    await user.click(within(composer).getByText("Reply"));

    expect(await within(panel).findByText(/saved your reply as a regular comment/)).toBeInTheDocument();
  });
});

describe("Feature: Attach files from the comment editor", () => {
  function useUploadMock(response: { ok: boolean; body: unknown }) {
    const inner = globalThis.fetch;
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      if (u.endsWith("/api/issues/PROJ-1/attachments") && init?.method === "POST") {
        return Promise.resolve({ ok: response.ok, status: response.ok ? 200 : 403, json: () => Promise.resolve(response.body) } as Response);
      }
      return inner(url, init);
    }) as typeof fetch;
  }

  const uploaded = (mediaId: string | null, mimeType = "image/png") => [{
    id: "950", filename: "image-20261130-101500.png", mimeType, size: 10, created: null, author: null, hasThumbnail: true, mediaId,
  }];

  async function editMyCommentAndAttach(file: File) {
    const { user, panel } = await openIssuePanel();
    const comments = await within(panel).findAllByTestId("comment");
    await user.click(await within(comments[0]).findByLabelText("Edit comment"));
    await user.upload(within(comments[0]).getByTestId("attach-input"), file);
    return { user, panel, comment: comments[0] };
  }

  it("Given I attach a pasted screenshot, then it uploads with a unique name and is embedded so Jira renders it too", async () => {
    useUploadMock({ ok: true, body: uploaded("3dde4b8f-77a5-4628-8fe7-34ad74696269") });
    const { user, comment } = await editMyCommentAndAttach(new File(["png"], "image.png", { type: "image/png" }));

    await waitFor(() => {
      const post = fetchCalls().find(([url, init]) => url.endsWith("/attachments") && init?.method === "POST");
      expect(post).toBeDefined();
      const sent = (post![1]!.body as FormData).getAll("files")[0] as File;
      expect(sent.name).toMatch(/^image-\d{8}-\d{6}\.png$/);
    });

    await user.click(within(comment).getByText("Save"));
    await waitFor(() => {
      const put = fetchCalls().find(([url, init]) => url.endsWith("/comments/c2") && init?.method === "PUT");
      expect(put).toBeDefined();
      const content = JSON.parse(put![1]!.body as string).body_adf.content;
      expect(content).toContainEqual({
        type: "mediaSingle",
        attrs: { layout: "center" },
        content: [{ type: "media", attrs: { type: "file", id: "3dde4b8f-77a5-4628-8fe7-34ad74696269", collection: "", alt: "image-20261130-101500.png" } }],
      });
      expect(content[0].content[0].text).toBe("My own plain comment");
    });
  });

  it("Given Jira did not expose a media id, then a link to the attachment is inserted instead", async () => {
    useUploadMock({ ok: true, body: uploaded(null, "application/pdf") });
    const { user, comment } = await editMyCommentAndAttach(new File(["%PDF"], "spec.pdf", { type: "application/pdf" }));

    await within(comment).findByText(/📎 image-20261130-101500\.png/);
    await user.click(within(comment).getByText("Save"));
    await waitFor(() => {
      const put = fetchCalls().find(([url, init]) => url.endsWith("/comments/c2") && init?.method === "PUT");
      const json = JSON.stringify(JSON.parse(put![1]!.body as string).body_adf);
      expect(json).toContain("https://test.atlassian.net/rest/api/3/attachment/content/950");
    });
  });

  it("Given the upload fails, then the error is shown and nothing is inserted", async () => {
    useUploadMock({ ok: false, body: { detail: "You do not have permission to create attachments" } });
    const { comment } = await editMyCommentAndAttach(new File(["x"], "a.png", { type: "image/png" }));

    expect(await within(comment).findByRole("alert")).toHaveTextContent("You do not have permission to create attachments");
    expect(within(comment).queryByTestId("preserved-adf")).not.toBeInTheDocument();
  });
});
