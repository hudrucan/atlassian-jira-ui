import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { createWrapper, fetchCalls } from "../../test/utils";

describe("Feature: Recent projects with server-side search", () => {
  const P = (key: string, name: string) => ({ id: key, key, name });
  const all = [P("AAA", "Alpha"), P("BBB", "Bravo"), P("CCC", "Charlie"), P("DDD", "Delta")];

  function useProjectMocks() {
    const inner = globalThis.fetch;
    globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      if (u.includes("/api/projects/recent")) return ok([P("BBB", "Bravo")]);
      if (u.includes("/api/projects/search")) {
        const q = new URL(u, "http://x").searchParams.get("query");
        return ok(q === "del" ? [P("DDD", "Delta")] : []);
      }
      if (u.match(/\/api\/projects$/)) return ok(all);
      return inner(url, init);
    }) as typeof fetch;
  }

  it("Given I picked Charlie before and Jira recently saw Bravo, then the sidebar lists only those, mine first", async () => {
    localStorage.setItem("jira-ui-recent-projects", JSON.stringify(["CCC"]));
    useProjectMocks();
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    await user.click(await screen.findByLabelText("Toggle sidebar"));
    const sidebar = screen.getAllByRole("navigation", { name: "Sidebar navigation" }).at(-1)!;
    await within(sidebar).findByText("Bravo");
    const names = within(sidebar).getAllByTitle(/^[A-Z]{3} · /).map((b) => b.getAttribute("title"));
    expect(names).toEqual(["CCC · Charlie", "BBB · Bravo"]);
    expect(within(sidebar).queryByText("Alpha")).not.toBeInTheDocument();
  });

  it("Given more than three recent projects, then the sidebar shows only three until I search", async () => {
    localStorage.setItem("jira-ui-recent-projects", JSON.stringify(["AAA", "CCC", "DDD"]));
    useProjectMocks();
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    await user.click(await screen.findByLabelText("Toggle sidebar"));
    const sidebar = screen.getAllByRole("navigation", { name: "Sidebar navigation" }).at(-1)!;
    await within(sidebar).findByText("Alpha");
    await new Promise((r) => setTimeout(r, 50)); // let Jira's recents (Bravo) arrive too
    const names = within(sidebar).getAllByTitle(/^[A-Z]{3} · /).map((b) => b.getAttribute("title"));
    expect(names).toEqual(["AAA · Alpha", "CCC · Charlie", "DDD · Delta"]);
  });

  it("Given I type in the sidebar search, then Jira's project search is queried and its results shown", async () => {
    useProjectMocks();
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    await user.click(await screen.findByLabelText("Toggle sidebar"));
    const sidebar = screen.getAllByRole("navigation", { name: "Sidebar navigation" }).at(-1)!;
    await user.type(within(sidebar).getByLabelText("Search projects"), "del");

    expect(await within(sidebar).findByText("Delta")).toBeInTheDocument();
    expect(within(sidebar).getByText("Results")).toBeInTheDocument();
    expect(fetchCalls().some(([url]) => url.includes("/api/projects/search?query=del"))).toBe(true);
  });

  it("Given I select a project, then it is remembered as most recent", async () => {
    useProjectMocks();
    const user = userEvent.setup();
    render(<App />, { wrapper: createWrapper() });

    await user.click(await screen.findByLabelText("Toggle sidebar"));
    const sidebar = screen.getAllByRole("navigation", { name: "Sidebar navigation" }).at(-1)!;
    await user.click(await within(sidebar).findByText("Bravo"));

    await waitFor(() => expect(JSON.parse(localStorage.getItem("jira-ui-recent-projects")!)[0]).toBe("BBB"));
  });

  it("Given the Home page, then the projects list shows recents only, not every project", async () => {
    localStorage.setItem("jira-ui-view", JSON.stringify("dashboard"));
    useProjectMocks();
    render(<App />, { wrapper: createWrapper() });

    const grid = await screen.findByTestId("dashboard-projects");
    await within(grid).findByText("Bravo");
    expect(within(grid).queryByText("Alpha")).not.toBeInTheDocument();
    expect(within(grid).queryByText("Delta")).not.toBeInTheDocument();
  });
});
