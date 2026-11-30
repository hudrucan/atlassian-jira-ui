import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AdfRenderer } from "./AdfRenderer";

const text = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });

describe("Feature: ADF tables", () => {
  it("Given merged header cells, coloured cells and column widths, then spans, tinted backgrounds and widths are kept", () => {
    const table = {
      type: "doc",
      version: 1,
      content: [{
        type: "table",
        content: [
          { type: "tableRow", content: [
            { type: "tableHeader", attrs: { colwidth: [240] }, content: [text("Participants")] },
            { type: "tableHeader", attrs: { colspan: 5 }, content: [text("Week 1")] },
          ] },
          { type: "tableRow", content: [
            { type: "tableCell", attrs: { rowspan: 2 }, content: [text("Alice")] },
            { type: "tableCell", attrs: { background: "#ffbdad" }, content: [text("off")] },
          ] },
        ],
      }],
    };
    render(<AdfRenderer node={table} />);

    const week = screen.getByText("Week 1").closest("th")!;
    expect(week).toHaveAttribute("colspan", "5");
    expect(screen.getByText("Participants").closest("th")!.style.minWidth).toBe("240px");
    expect(screen.getByText("Alice").closest("td")).toHaveAttribute("rowspan", "2");
    const style = screen.getByText("off").closest("td")!.getAttribute("style") ?? "";
    expect(style).toContain("color-mix");
    expect(style).toMatch(/#ffbdad|255,\s*189,\s*173/i);
  });

  it("Given bogus span or colour values, then they are ignored", () => {
    const table = {
      type: "table",
      content: [{ type: "tableRow", content: [
        { type: "tableCell", attrs: { colspan: "5; x", rowspan: 1, background: "red; position:fixed" }, content: [text("cell")] },
      ] }],
    };
    render(<AdfRenderer node={table} />);
    const cell = screen.getByText("cell").closest("td")!;
    expect(cell).not.toHaveAttribute("colspan");
    expect(cell).not.toHaveAttribute("rowspan");
    expect(cell).not.toHaveAttribute("style");
  });
});
