import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { createWrapper, fetchCalls, fetchMock } from "../../test/utils";

const issueListCalls = () => fetchCalls().filter(([url]) => /\/api\/issues\?/.test(String(url))).length;

function touch(el: Element, type: "touchStart" | "touchMove" | "touchEnd", y: number, x = 100) {
  const touches = type === "touchEnd" ? [] : [{ clientX: x, clientY: y, identifier: 0, target: el }];
  fireEvent[type](el, { touches, changedTouches: touches });
}

describe("Feature: Manual refresh", () => {
  describe("Scenario: Refresh button refetches what is on screen", () => {
    it("Given the list is loaded and still fresh, when Refresh is clicked, then the list is fetched again", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const before = issueListCalls();

      await user.click(screen.getByRole("button", { name: "Refresh" }));

      await waitFor(() => expect(issueListCalls()).toBeGreaterThan(before));
    });

    it("Given Refresh is clicked, then a progress bar shows while it runs and a brief 'Updated' after, without blocking the page", async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      // Hold the refetch so the in-progress state can be seen.
      const inner = fetchMock().getMockImplementation()!;
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => { release = r; });
      fetchMock().mockImplementation((url: string | URL | Request, init?: RequestInit) => gate.then(() => inner(url, init)));

      await user.click(screen.getByRole("button", { name: "Refresh" }));
      expect(screen.getByTestId("top-progress")).toBeInTheDocument();
      expect(screen.getByText("PROJ-1")).toBeVisible(); // content stays usable meanwhile

      release();
      expect(await screen.findByTestId("refresh-toast")).toHaveTextContent("Updated");
      expect(screen.queryByTestId("top-progress")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Pull down to refresh on touch screens", () => {
    it("Given the page is at the top, when pulled down far enough, then the list is fetched again", async () => {
      render(<App />, { wrapper: createWrapper() });
      const row = await screen.findByText("PROJ-1");
      const before = issueListCalls();

      touch(row, "touchStart", 100);
      touch(row, "touchMove", 160);
      expect(screen.getByTestId("pull-indicator")).toBeInTheDocument();
      touch(row, "touchMove", 260);
      touch(row, "touchEnd", 260);

      await waitFor(() => expect(issueListCalls()).toBeGreaterThan(before));
    });

    it("Given a short pull, when released, then nothing is refetched", async () => {
      render(<App />, { wrapper: createWrapper() });
      const row = await screen.findByText("PROJ-1");
      const before = issueListCalls();

      touch(row, "touchStart", 100);
      touch(row, "touchMove", 150);
      touch(row, "touchEnd", 150);

      await new Promise((r) => setTimeout(r, 50));
      expect(issueListCalls()).toBe(before);
      expect(screen.queryByTestId("pull-indicator")).not.toBeInTheDocument();
    });

    it("Given a sideways swipe, when released, then nothing is refetched", async () => {
      render(<App />, { wrapper: createWrapper() });
      const row = await screen.findByText("PROJ-1");
      const before = issueListCalls();

      touch(row, "touchStart", 100, 100);
      touch(row, "touchMove", 130, 300);
      touch(row, "touchMove", 300, 300);
      touch(row, "touchEnd", 300, 300);

      await new Promise((r) => setTimeout(r, 50));
      expect(issueListCalls()).toBe(before);
    });
  });
});
