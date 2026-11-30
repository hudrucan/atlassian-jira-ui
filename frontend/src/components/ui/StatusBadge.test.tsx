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
