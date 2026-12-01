import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { createWrapper, fetchCalls, fetchMock } from "../../test/utils";
import type { NotificationEvent } from "../../types";
import { LEGACY_READ_KEY } from "./readState";

const HOUR = 3_600_000;

function event(id: string, hoursAgo: number, over: Partial<NotificationEvent> = {}): NotificationEvent {
  const epochMs = Date.now() - hoursAgo * HOUR;
  return {
    id,
    type: "comment",
    timestamp: new Date(epochMs).toISOString(),
    epochMs,
    actor: { accountId: "other-9", displayName: "Evan Park", avatarUrl: "" },
    issue: { key: "PROJ-1", summary: "Login page broken", type: "Bug", status: "To Do", statusCategory: "new" },
    direct: true,
    ...over,
  };
}

const MENTION = event("c:1:c1", 1, { type: "mention", commentId: "c1", excerpt: "@Dana Lee please check the screenshot" });
const STATUS = event("h:2:9", 2, {
  type: "status",
  direct: false,
  issue: { key: "PROJ-2", summary: "Add dark mode", type: "Story", status: "Done", statusCategory: "done" },
  changes: [{ field: "Status", from: "In Progress", to: "Done" }],
});
const OLDER = event("c:1:c9", 3, { type: "comment", excerpt: "older note" });

/** Serve two notification pages (cursor "p2" for the second); everything else uses the default mock. */
function mockNotifications(page1: NotificationEvent[], page2: NotificationEvent[] = []) {
  const base = fetchMock().getMockImplementation()!;
  globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === "string" ? url : url.toString();
    if (u.includes("/api/notifications") && !u.includes("/api/notifications/read")) {
      const second = new URL(u, "http://x").searchParams.get("cursor") === "p2";
      const body = second
        ? { events: page2, nextCursor: null }
        : { events: page1, nextCursor: page2.length ? "p2" : null };
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
    }
    return base(url, init);
  });
}

async function openBell() {
  const user = userEvent.setup();
  render(<App />, { wrapper: createWrapper() });
  await screen.findByText("PROJ-1");
  await user.click(screen.getByRole("button", { name: /^Notifications/ }));
  const panel = await screen.findByRole("dialog", { name: "Notifications" });
  return { user, panel };
}

describe("Feature: Notifications bell", () => {
  describe("Scenario: Unread badge", () => {
    it("Given two unread direct notifications, then the bell shows 2 and the tab title carries the count", async () => {
      mockNotifications([MENTION, STATUS, OLDER]);
      render(<App />, { wrapper: createWrapper() });
      expect(await screen.findByTestId("notifications-badge")).toHaveTextContent("2");
      expect(document.title).toBe("(2) Taskara");
    });

    it("Given only non-direct notifications are unread, then the bell shows a dot instead of a number", async () => {
      mockNotifications([STATUS]);
      render(<App />, { wrapper: createWrapper() });
      expect(await screen.findByTestId("notifications-dot")).toBeInTheDocument();
      expect(screen.queryByTestId("notifications-badge")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Direct and All tabs", () => {
    it("Given the panel is open, then Direct lists mentions/comments and All adds watched activity", async () => {
      mockNotifications([MENTION, STATUS, OLDER]);
      const { user, panel } = await openBell();
      await waitFor(() => expect(within(panel).getAllByTestId("notification-item")).toHaveLength(2));
      expect(within(panel).getByText(/mentioned you/)).toBeInTheDocument();
      expect(within(panel).getByText(/@Dana Lee please check/)).toBeInTheDocument();

      await user.click(within(panel).getByRole("tab", { name: "All" }));
      expect(within(panel).getAllByTestId("notification-item")).toHaveLength(3);
      expect(within(panel).getByText(/moved it to Done/)).toBeInTheDocument();
    });
  });

  describe("Scenario: Navigating from a notification", () => {
    it("Given Taskara was closed and a push is tapped, when it opens on ?issue=…&comment=…, then that comment is highlighted", async () => {
      window.history.replaceState(null, "", "/list?issue=PROJ-1&comment=c1");
      render(<App />, { wrapper: createWrapper() });
      await waitFor(() => {
        const highlighted = screen.getAllByTestId("comment").find((c) => c.dataset.highlighted);
        expect(highlighted).toHaveTextContent("please check the screenshot");
      });
    });

    it("Given a mention notification, when clicked, then the issue opens and the comment is highlighted", async () => {
      mockNotifications([MENTION]);
      const { user, panel } = await openBell();
      await user.click(await within(panel).findByText(/mentioned you/));

      expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();
      expect(await screen.findByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument();
      await waitFor(() => {
        const highlighted = screen.getAllByTestId("comment").find((c) => c.dataset.highlighted);
        expect(highlighted).toHaveTextContent("please check the screenshot");
      });
      expect(window.location.search).toBe("?issue=PROJ-1");
      // opened → read, on the server (shared by every device)
      const post = fetchCalls().find(([u, init]) => String(u).endsWith("/api/notifications/read") && init?.method === "POST");
      expect(JSON.parse(String(post![1]!.body)).ids).toEqual([MENTION.id]);
    });
  });

  describe("Scenario: Read state", () => {
    it("Given unread notifications, when Mark all read is clicked, then the badge clears and Unread only shows nothing", async () => {
      mockNotifications([MENTION, OLDER]);
      const { user, panel } = await openBell();
      await within(panel).findAllByTestId("notification-item");
      await user.click(within(panel).getByRole("button", { name: "Mark all read" }));

      expect(screen.queryByTestId("notifications-badge")).not.toBeInTheDocument();
      expect(document.title).toBe("Taskara");
      await user.click(within(panel).getByLabelText("Unread only"));
      expect(within(panel).getByTestId("notifications-empty")).toHaveTextContent(/all caught up/);
    });

    it("Given I marked all read on one device, when another device opens the app, then nothing is unread there either", async () => {
      mockNotifications([MENTION, OLDER]);
      const { user, panel } = await openBell();
      await within(panel).findAllByTestId("notification-item");
      await user.click(within(panel).getByRole("button", { name: "Mark all read" }));
      await waitFor(() => expect(fetchCalls().some(([u, i]) => String(u).endsWith("/read-all") && i?.method === "POST")).toBe(true));

      // A second "device": fresh app and cache, same server.
      document.body.innerHTML = "";
      render(<App />, { wrapper: createWrapper() });
      await screen.findAllByText("PROJ-1");
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByTestId("notifications-badge")).not.toBeInTheDocument();
    });

    it("Given read state saved in this browser by an older version, then it is moved to the server once", async () => {
      const before = Date.now() - 2 * HOUR;
      localStorage.setItem(LEGACY_READ_KEY, JSON.stringify({ before, ids: [MENTION.id] }));
      mockNotifications([MENTION, OLDER]);
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");

      await waitFor(() => expect(localStorage.getItem(LEGACY_READ_KEY)).toBeNull());
      const posts = fetchCalls().filter(([u, i]) => String(u).includes("/api/notifications/read") && i?.method === "POST");
      expect(posts.map(([u, i]) => [String(u).split("/").pop(), JSON.parse(String(i!.body))])).toEqual([
        ["read-all", { before }],
        ["read", { ids: [MENTION.id] }],
      ]);
    });

    it("Given activity older than a day on first use, then it starts out read", async () => {
      mockNotifications([event("c:1:old", 30)]);
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      await waitFor(() => expect(fetchCalls().some(([u]) => u.includes("/api/notifications"))).toBe(true));
      expect(screen.queryByTestId("notifications-badge")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Lazy loading", () => {
    it("Given only the first page is needed, then older pages are not fetched until asked for", async () => {
      mockNotifications([MENTION], [OLDER]);
      const { panel } = await openBell();
      await within(panel).findByText(/mentioned you/);
      expect(fetchCalls().filter(([u]) => u.includes("/api/notifications") && u.includes("cursor="))).toHaveLength(0);
      expect(within(panel).queryByTestId("notifications-end")).not.toBeInTheDocument();
    });

    it("Given more pages, then the next page is fetched with the cursor and appended", async () => {
      mockNotifications([MENTION], [OLDER]);
      const { user, panel } = await openBell();
      await within(panel).findByText(/mentioned you/);
      expect(within(panel).getAllByTestId("notification-item")).toHaveLength(1);

      await user.click(within(panel).getByRole("button", { name: "Load more" }));
      await waitFor(() => expect(within(panel).getAllByTestId("notification-item")).toHaveLength(2));
      expect(fetchCalls().some(([u]) => u.includes("cursor=p2"))).toBe(true);
      expect(within(panel).queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
      expect(within(panel).getByTestId("notifications-end")).toHaveTextContent(/everything from the last 14 days/);
    });
  });
});

describe("Feature: Confluence notifications", () => {
  const PAGE_MENTION = event("cf:c:77", 1, {
    type: "mention", source: "confluence", issue: undefined, commentId: "77",
    page: { id: "5550001", title: "Q4 design review" }, excerpt: "@Dana Lee can you check the flow?",
  });
  const PAGE_EDIT = event("cf:p:5550002:4", 2, {
    type: "page", source: "confluence", issue: undefined, direct: false, page: { id: "5550002", title: "Release notes" },
  });

  it("Given a Confluence mention and a page edit, then both show with the page title (the edit under All)", async () => {
    mockNotifications([PAGE_MENTION, PAGE_EDIT]);
    const { user, panel } = await openBell();
    const mention = (await within(panel).findByText(/mentioned you/)).closest("button")!;
    expect(mention).toHaveTextContent("Q4 design review");
    expect(mention).toHaveTextContent("Confluence");
    expect(within(panel).queryByText(/edited a page you follow/)).not.toBeInTheDocument(); // not direct

    await user.click(within(panel).getByRole("tab", { name: "All" }));
    expect(await within(panel).findByText(/edited a page you follow/)).toBeInTheDocument();
  });

  it("Given a Confluence notification, when clicked, then the page opens in the Confluence reader", async () => {
    mockNotifications([PAGE_MENTION]);
    const { user, panel } = await openBell();
    await user.click(await within(panel).findByText(/mentioned you/));

    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/confluence?page=5550001"));
    const post = fetchCalls().find(([u, init]) => String(u).endsWith("/api/notifications/read") && init?.method === "POST");
    expect(JSON.parse(String(post![1]!.body)).ids).toEqual(["cf:c:77"]);
  });
});

describe("Feature: Live notifications (stream)", () => {
  class FakeEventSource {
    static last: FakeEventSource | null = null;
    listeners: Record<string, ((e: MessageEvent) => void)[]> = {};
    onerror: (() => void) | null = null;
    constructor(public url: string) { FakeEventSource.last = this; }
    addEventListener(type: string, fn: (e: MessageEvent) => void) { (this.listeners[type] ??= []).push(fn); }
    close() {}
    emit(type: string, data: unknown = {}) {
      act(() => (this.listeners[type] ?? []).forEach((fn) => fn({ data: JSON.stringify(data) } as MessageEvent)));
    }
  }

  function withStream(run: (es: () => FakeEventSource) => Promise<void>) {
    return async () => {
      const original = globalThis.EventSource;
      globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
      try {
        await run(() => FakeEventSource.last!);
      } finally {
        globalThis.EventSource = original;
      }
    };
  }

  const feedCalls = () => fetchCalls().filter(([u]) => /\/api\/notifications\?/.test(String(u))).length;

  it("Given the bell is open in a tab, then it listens to the notification stream", withStream(async (es) => {
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");
    expect(es().url).toBe("/api/notifications/stream");
  }));

  it("Given the stream reports new activity, then the feed is fetched again at once", withStream(async (es) => {
    mockNotifications([OLDER]);
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");
    await waitFor(() => expect(feedCalls()).toBe(1));
    es().emit("ready");
    expect(feedCalls()).toBe(1); // first connect: nothing to catch up on

    mockNotifications([MENTION, OLDER]);
    es().emit("notifications", { events: [MENTION] });
    // The badge can only reach 2 by fetching the feed again.
    await waitFor(() => expect(screen.getByTestId("notifications-badge")).toHaveTextContent("2"));
  }));

  it("Given another device marks everything read, then this tab's badge clears without refetching", withStream(async (es) => {
    mockNotifications([MENTION]);
    render(<App />, { wrapper: createWrapper() });
    expect(await screen.findByTestId("notifications-badge")).toBeInTheDocument();

    es().emit("read", { before: Date.now(), ids: [] });
    await waitFor(() => expect(screen.queryByTestId("notifications-badge")).not.toBeInTheDocument());
  }));
});
