import { describe, expect, it } from "vitest";
import { epicChipClass } from "./EpicChip";

describe("Feature: Epic colours from Jira", () => {
  it("Given Jira's colour names, then each maps to its hue, dark_ to a deeper shade, unknown to the default", () => {
    expect(epicChipClass("orange")).toContain("bg-orange-100");
    expect(epicChipClass("dark_orange")).toContain("bg-orange-200");
    expect(epicChipClass("grey")).toContain("bg-zinc-100");
    expect(epicChipClass(null)).toBe(epicChipClass("purple"));
    expect(epicChipClass("not-a-colour")).toBe(epicChipClass("purple"));
  });
});
