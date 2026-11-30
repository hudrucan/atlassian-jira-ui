import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AdfRenderer, isNeutralColor } from "./AdfRenderer";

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
    const off = screen.getByText("off").closest("td")!;
    expect(off.style.getPropertyValue("--cell-bg")).toBe("#ffbdad");
    expect(off).toHaveClass("adf-cell-bg");
    expect(off).not.toHaveClass("adf-cell-neutral");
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

  it("Given white/grey fills, then they are marked neutral (dropped on the dark theme) unlike coloured ones", () => {
    expect(isNeutralColor("#ffffff")).toBe(true);
    expect(isNeutralColor("#f4f5f7")).toBe(true);
    expect(isNeutralColor("#ddd")).toBe(true);
    expect(isNeutralColor("#ffbdad")).toBe(false);
    expect(isNeutralColor("#e3fcef")).toBe(false);
    expect(isNeutralColor("#deebff")).toBe(false);

    render(<AdfRenderer node={{ type: "table", content: [{ type: "tableRow", content: [
      { type: "tableCell", attrs: { background: "#f4f5f7" }, content: [text("grey")] },
    ] }] }} />);
    expect(screen.getByText("grey").closest("td")).toHaveClass("adf-cell-bg", "adf-cell-neutral");
  });
});
