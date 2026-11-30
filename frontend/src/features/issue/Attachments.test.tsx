import { within } from "@testing-library/react";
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
});
