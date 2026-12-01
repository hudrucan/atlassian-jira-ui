import { describe, expect, it } from "vitest";
import { relativeTime } from "./format";

describe("Feature: Jira-style relative time", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const ago = (s: number) => relativeTime(now - s * 1000, now);
  it("Given recent times, then they read like Jira", () => {
    expect(ago(20)).toBe("just now");
    expect(ago(60)).toBe("1 minute ago");
    expect(ago(5 * 60)).toBe("5 minutes ago");
    expect(ago(3600)).toBe("1 hour ago");
    expect(ago(26 * 3600)).toBe("yesterday");
    expect(ago(3 * 86400)).toBe("3 days ago");
  });
  it("Given a week or more, then a date is shown (with the year only when it differs)", () => {
    expect(ago(10 * 86400)).not.toMatch(/ago|2026/);
    expect(relativeTime(Date.parse("2025-06-01T12:00:00Z"), now)).toMatch(/2025/);
  });
});
