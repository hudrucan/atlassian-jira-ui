import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";
import { createWrapper, fetchCalls, openIssuePanel } from "../test/utils";
import { parseRoute, routeUrl } from "./router";

const url = () => window.location.pathname + window.location.search;

async function goBack() {
  await act(async () => {
    window.history.back();
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe("Feature: Opening a link loads only what it names", () => {
  it("Given the last session used another project, when /list?project=PROJ is opened, then no other project's issues are fetched", async () => {
    localStorage.setItem("jira-ui-project", JSON.stringify("OTHER"));
    localStorage.setItem("jira-ui-view", JSON.stringify("board"));
    window.history.replaceState(null, "", "/list?project=PROJ");
    render(<App />, { wrapper: createWrapper() });
    await screen.findByText("PROJ-1");

    const lists = fetchCalls().map(([u]) => String(u)).filter((u) => /\/api\/(issues\?|boards)/.test(u));
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.every((u) => u.includes("project=PROJ"))).toBe(true);
  });
});

describe("Feature: Browser Back/Forward navigation", () => {
  describe("Scenario: URL mirrors the route", () => {
    it("Given the app loads at /, then the URL shows the current view", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      expect(url()).toBe("/list");
    });

    it("Given an issue is opened, then the URL carries the issue key", async () => {
      await openIssuePanel();
      expect(url()).toBe("/list?issue=PROJ-1");
    });
  });

  describe("Scenario: Back closes an opened issue", () => {
    it("Given an issue was opened from the list, when Back is pressed, then the panel closes and the list stays", async () => {
      await openIssuePanel();
      await goBack();
      await waitFor(() => expect(screen.queryByRole("dialog", { name: /Issue detail/ })).not.toBeInTheDocument());
      expect(url()).toBe("/list");
      expect(screen.getByText("PROJ-1")).toBeInTheDocument();
    });

    it("Given an issue was opened then closed, when Back is pressed, then the app returns to the page before the list", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Board/ }));
      await user.click(screen.getByRole("tab", { name: /List/ }));
      await user.click((await screen.findByText("PROJ-1")).closest("tr")!);
      await screen.findByRole("dialog", { name: /Issue detail/ });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(url()).toBe("/list"));
      await goBack();
      await waitFor(() => expect(url()).toBe("/board"));
      expect(screen.getByRole("tab", { name: /Board/ })).toHaveAttribute("aria-selected", "true");
    });
  });

  describe("Scenario: Back returns to the previous tab", () => {
    it("Given the user switched from List to Home, when Back is pressed, then List is shown again", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByRole("tab", { name: /Home/ }));
      expect(await screen.findByTestId("dashboard-page")).toBeInTheDocument();
      expect(url()).toBe("/dashboard");
      await goBack();
      await waitFor(() => expect(screen.getByRole("tab", { name: /List/ })).toHaveAttribute("aria-selected", "true"));
      expect(url()).toBe("/list");
    });
  });

  describe("Scenario: Deep link / refresh restores the route", () => {
    it("Given the URL names a view and an issue, when the app loads, then that view and issue are shown", async () => {
      window.history.replaceState(null, "", "/board?issue=PROJ-1");
      render(<App />, { wrapper: createWrapper() });
      // The panel swaps its loading shell for the loaded one, so re-query instead of holding a node.
      await waitFor(() => expect(screen.getByRole("dialog", { name: /Issue detail/ })).toHaveTextContent("PROJ-1"));
      expect(screen.getByRole("tab", { name: /Board/ })).toHaveAttribute("aria-selected", "true");
      expect(url()).toBe("/board?issue=PROJ-1");
    });
  });

  describe("Scenario: Route parsing rejects junk", () => {
    it("Given unknown views and malformed keys, then they are ignored", () => {
      expect(parseRoute({ pathname: "/evil", search: "?issue=<x>&project=a b" })).toEqual({});
      expect(parseRoute({ pathname: "/board/", search: "?project=PROJ&issue=PROJ-12" }))
        .toEqual({ view: "board", project: "PROJ", issue: "PROJ-12" });
      expect(parseRoute({ pathname: "/sprint", search: "" })).toEqual({}); // removed view
      expect(routeUrl({ view: "board", project: "", issue: null, page: null })).toBe("/board");
      expect(routeUrl({ view: "confluence", project: "", issue: null, page: "123" })).toBe("/confluence?page=123");
      expect(parseRoute({ pathname: "/confluence", search: "?page=123" })).toEqual({ view: "confluence", page: "123" });
      expect(parseRoute({ pathname: "/confluence", search: "?page=abc" })).toEqual({ view: "confluence" });
    });
  });
});
