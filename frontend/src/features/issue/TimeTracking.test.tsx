import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../App";
import { _handleSettingsUrl, setupFetchMock } from "../../test/fetchMock";
import { createWrapper, fetchMock } from "../../test/utils";

/* ── Time Tracking (10.1-10.4) ── */

describe("Feature: Display logged vs estimated time (10.3)", () => {
  describe("Scenario: Time tracking progress bar is displayed", () => {
    it("Given the issue has time tracking data, then the progress bar shows logged vs estimated", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByText("PROJ-1"));
      expect(await screen.findByTestId("time-tracking-bar")).toBeInTheDocument();
      expect(screen.getByTestId("time-logged")).toHaveTextContent("Logged: 2h");
      expect(screen.getByTestId("time-estimated")).toHaveTextContent("Estimated: 4h");
    });

    it("Given the issue has time tracking data, then the percentage is shown", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByText("PROJ-1"));
      expect(await screen.findByTestId("time-percent")).toHaveTextContent("50%");
    });
  });

  describe("Scenario: Progress bar has correct visual state", () => {
    it("Given time tracking data exists, then a progressbar element is rendered", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByText("PROJ-1"));
      await screen.findByTestId("time-tracking-bar");
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    });
  });
});

describe("Feature: Work log history (10.4)", () => {
  describe("Scenario: Work log entries are displayed", () => {
    it("Given the issue has work logs, then entries are shown with time and author", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByText("PROJ-1"));
      expect(await screen.findByTestId("worklog-history")).toBeInTheDocument();
      const entries = screen.getAllByTestId("worklog-entry");
      expect(entries).toHaveLength(2);
      expect(entries[0]).toHaveTextContent("1h");
      expect(entries[0]).toHaveTextContent("Alice Martin");
      expect(entries[0]).toHaveTextContent("Worked on login form");
    });
  });

  describe("Scenario: Work log shows entry count", () => {
    it("Given the issue has 2 work logs, then the header shows the count", async () => {
      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByText("PROJ-1"));
      expect(await screen.findByText(/Work Log \(2 entries\)/)).toBeInTheDocument();
    });
  });

  describe("Scenario: No work logs shows empty message", () => {
    it("Given the issue has no work logs, then a message indicates no work logged", async () => {
      setupFetchMock();
      // Override worklog response to empty
      const originalFetch = fetchMock();
      const originalImpl = originalFetch.getMockImplementation()!;
      globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
        const urlStr = typeof url === "string" ? url : url.toString();
        const settingsResp = _handleSettingsUrl(urlStr);
        if (settingsResp) return Promise.resolve(settingsResp);
        if (urlStr.match(/\/api\/issues\/[A-Z]+-\d+\/worklog/) && (!init?.method || init.method === "GET")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ worklogs: [], total: 0 }),
          } as Response);
        }
        return originalImpl(url, init);
      });

      render(<App />, { wrapper: createWrapper() });
      await screen.findByText("PROJ-1");
      const user = userEvent.setup();
      await user.click(screen.getByText("PROJ-1"));
      expect(await screen.findByTestId("no-worklogs")).toHaveTextContent("No work logged yet.");
    });
  });
});
