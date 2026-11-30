import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "./StatusBadge";

describe("Feature: Status badge colours", () => {
  it("Given a custom done status like 'Closed', then it is green like Done, not grey", () => {
    render(<StatusBadge status="Closed" category="done" />);
    expect(screen.getByText("Closed")).toHaveClass("bg-green-600");
  });

  it("Given a custom in-progress status, then it is blue; an unknown status without category stays grey", () => {
    render(<><StatusBadge status="QA Testing" category="indeterminate" /><StatusBadge status="Mystery" /></>);
    expect(screen.getByText("QA Testing")).toHaveClass("bg-blue-600");
    expect(screen.getByText("Mystery")).toHaveClass("bg-zinc-700");
  });

  it("Given 'In Review', then it keeps its own colour", () => {
    render(<StatusBadge status="In Review" category="indeterminate" />);
    expect(screen.getByText("In Review")).toHaveClass("bg-purple-600");
  });
});

describe("Feature: Priority icons", () => {
  it("Given Jira has an icon for the priority, then Jira's icon is shown (via the backend), else a dot", async () => {
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { PriorityIcon } = await import("./StatusBadge");
    const client = new QueryClient();
    client.setQueryData(["priorities"], [{ id: "11034", name: "P0", iconUrl: "https://x.atlassian.net/p0.png" }, { id: "3", name: "Medium", iconUrl: "" }]);
    render(
      <QueryClientProvider client={client}>
        <PriorityIcon priority="P0" />
        <PriorityIcon priority="Medium" />
      </QueryClientProvider>,
    );
    expect(screen.getByAltText("Priority: P0")).toHaveAttribute("src", "/api/priorities/11034/icon");
    expect(screen.getByRole("img", { name: "Priority: Medium" }).tagName).toBe("SPAN");
  });
});

describe("Feature: Status colours shared with the status picker", () => {
  it("Given a done-category status, then statusColor is green", async () => {
    const { statusColor } = await import("./StatusBadge");
    expect(statusColor("Public release", "done")).toContain("bg-green-600");
    expect(statusColor("Ready for PO signoff", "indeterminate")).toContain("bg-blue-600");
  });
});
