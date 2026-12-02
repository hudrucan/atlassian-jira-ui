import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { AGENT_RUNS_KEY } from "../../lib/preferences";
import { createWrapper, fetchMock } from "../../test/utils";

/** Make /api/settings report an unconfigured connection; everything else keeps the default mock. */
function mockUnconfigured() {
  const base = fetchMock().getMockImplementation()!;
  globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === "string" ? url : url.toString();
    if (u.endsWith("/api/settings")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ jira_host: "", jira_email: "", jira_api_token_masked: "••••", configured: false }),
      } as Response);
    }
    return base(url, init);
  });
}

describe("Feature: API-token-only connection (no OAuth login)", () => {
  describe("Scenario: Unconfigured connection", () => {
    it("Given no API token is configured, then a setup screen points to Settings instead of a login", async () => {
      mockUnconfigured();
      render(<App />, { wrapper: createWrapper() });
      const open = await screen.findByRole("button", { name: /Open Settings/ });
      expect(screen.queryByText(/Login with Atlassian/i)).not.toBeInTheDocument();
      await userEvent.setup().click(open);
      expect(await screen.findByLabelText("API Token")).toBeInTheDocument();
    });
  });

  describe("Scenario: Backend not up yet", () => {
    it("Given /api/settings fails, then a waiting screen is shown (not setup), and the app loads once it answers", async () => {
      const base = fetchMock().getMockImplementation()!;
      let up = false;
      globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
        const u = typeof url === "string" ? url : url.toString();
        if (!up && u.endsWith("/api/settings")) return Promise.reject(new TypeError("Failed to fetch"));
        return base(url, init);
      });
      render(<App />, { wrapper: createWrapper() });
      expect(await screen.findByTestId("server-down")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Open Settings/ })).not.toBeInTheDocument();

      up = true;
      await userEvent.setup().click(screen.getByRole("button", { name: /Retry now/ }));
      expect(await screen.findByText("PROJ-1")).toBeInTheDocument();
    });
  });

  describe("Scenario: Configured connection", () => {
    it("Given the API token is configured, then the header has no Login button", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      expect(screen.queryByRole("link", { name: /Login/ })).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Settings page", () => {
    it("Given Settings is opened, then only the Jira connection is offered (no OAuth or auth toggles)", async () => {
      localStorage.setItem("jira-ui-view", JSON.stringify("settings"));
      render(<App />, { wrapper: createWrapper() });
      expect(await screen.findByText("Jira Connection")).toBeInTheDocument();
      expect(screen.queryByText(/OAuth/)).not.toBeInTheDocument();
      // the only switch is the agent-runs preference, no auth toggles
      expect(screen.getAllByRole("switch").map((s) => s.getAttribute("aria-label"))).toEqual(["Show agent runs"]);
    });

    it("Given agent runs are off by default, when the switch is turned on, then it is saved on this device", async () => {
      const user = userEvent.setup();
      localStorage.setItem("jira-ui-view", JSON.stringify("settings"));
      render(<App />, { wrapper: createWrapper() });
      const toggle = await screen.findByRole("switch", { name: "Show agent runs" });
      expect(toggle).not.toBeChecked();
      await user.click(toggle);
      expect(toggle).toBeChecked();
      expect(localStorage.getItem(AGENT_RUNS_KEY)).toBe("true");
    });
  });
});
