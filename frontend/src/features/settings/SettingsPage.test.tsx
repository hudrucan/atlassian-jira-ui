import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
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
      expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    });
  });
});
