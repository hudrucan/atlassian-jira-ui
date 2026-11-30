import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { detailWithAttachments } from "../../test/fixtures";
import { openIssuePanel } from "../../test/utils";

describe("Feature: Issue attachments", () => {
  describe("Scenario: Attachments are listed with open and download links", () => {
    it("Given the issue has two attachments, then each shows name, size, thumbnail/icon and proxied links", async () => {
      const { panel } = await openIssuePanel(detailWithAttachments);

      const list = await within(panel).findByTestId("attachments");
      expect(within(list).getByText("Attachments (2)")).toBeInTheDocument();
      const items = within(list).getAllByTestId("attachment");
      expect(items).toHaveLength(2);

      expect(within(items[0]).getByText("screenshot.png")).toBeInTheDocument();
      expect(within(items[0]).getByText(/135\.6 KB/)).toBeInTheDocument();
      expect(within(items[0]).getByTitle("Open screenshot.png")).toHaveAttribute("href", "/api/attachments/901/content");
      expect(items[0].querySelector("img")).toHaveAttribute("src", "/api/attachments/901/thumbnail");

      expect(within(items[1]).getByLabelText("Download Prototype.html")).toHaveAttribute("href", "/api/attachments/902/content?download=1");
      expect(items[1].querySelector("img")).toBeNull();
    });
  });

  describe("Scenario: No attachments section when there are none", () => {
    it("Given the issue has no attachments, then the attachments section is not rendered", async () => {
      const { panel } = await openIssuePanel();
      await within(panel).findByTestId("comments-section");
      expect(within(panel).queryByTestId("attachments")).not.toBeInTheDocument();
    });
  });

  describe("Scenario: Attachments open in an in-app viewer", () => {
    it("Given an image attachment, when its thumbnail is clicked, then the viewer shows it without leaving the app", async () => {
      const { user, panel } = await openIssuePanel(detailWithAttachments);
      const url = window.location.href;
      await user.click(await within(panel).findByTitle("Open screenshot.png"));

      const viewer = await screen.findByTestId("attachment-viewer");
      expect(within(viewer).getByRole("img", { name: "screenshot.png" })).toHaveAttribute("src", "/api/attachments/901/content");
      expect(within(viewer).getByText(/1 of 2/)).toBeInTheDocument();
      expect(window.location.href).toBe(url);
    });

    it("Given the viewer is open, when Escape is pressed, then only the viewer closes", async () => {
      const { user, panel } = await openIssuePanel(detailWithAttachments);
      await user.click(await within(panel).findByTitle("Open screenshot.png"));
      await screen.findByTestId("attachment-viewer");

      await user.keyboard("{Escape}");
      expect(screen.queryByTestId("attachment-viewer")).not.toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument();
    });

    it("Given the viewer is open, when the browser goes Back, then the viewer closes and the issue stays open", async () => {
      const { user, panel } = await openIssuePanel(detailWithAttachments);
      const search = window.location.search;
      await user.click(await within(panel).findByTitle("Open screenshot.png"));
      await screen.findByTestId("attachment-viewer");

      await act(async () => {
        window.history.back();
        await new Promise((r) => setTimeout(r, 20));
      });
      await waitFor(() => expect(screen.queryByTestId("attachment-viewer")).not.toBeInTheDocument());
      expect(screen.getByRole("dialog", { name: /Issue detail/ })).toBeInTheDocument();
      expect(window.location.search).toBe(search);
    });

    it("Given several attachments, when Next is used, then a file without preview offers a download", async () => {
      const { user, panel } = await openIssuePanel(detailWithAttachments);
      await user.click(await within(panel).findByTitle("Open screenshot.png"));
      const viewer = await screen.findByTestId("attachment-viewer");

      await user.click(within(viewer).getByRole("button", { name: "Next attachment" }));
      expect(within(viewer).getByText("Prototype.html")).toBeInTheDocument();
      expect(within(viewer).getByTestId("attachment-no-preview")).toBeInTheDocument();
      expect(within(viewer).getAllByRole("link", { name: /Download/ })[0]).toHaveAttribute("href", "/api/attachments/902/content?download=1");

      await user.keyboard("{ArrowRight}");
      expect(within(viewer).getByRole("img", { name: "screenshot.png" })).toBeInTheDocument();
    });

    it("Given a modified click (⌘/Ctrl), then the link is left to the browser (new tab) and no viewer opens", async () => {
      const { panel } = await openIssuePanel(detailWithAttachments);
      fireEvent.click(await within(panel).findByTitle("Open screenshot.png"), { metaKey: true });
      expect(screen.queryByTestId("attachment-viewer")).not.toBeInTheDocument();
    });
  });
});
