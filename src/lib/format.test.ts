import { describe, expect, it } from "vitest";
import { formatNumber, timeAgo } from "./format";

describe("timeAgo", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  it.each([
    ["2026-12-02T11:59:30Z", "just now"],
    ["2026-12-02T11:15:00Z", "45m ago"],
    ["2026-12-02T07:00:00Z", "5h ago"],
    ["2026-11-29T12:00:00Z", "3d ago"],
  ])("%s -> %s", (iso, expected) => {
    expect(timeAgo(iso, now)).toBe(expected);
  });

  it("shows a date for anything older than a week", () => {
    expect(timeAgo("2026-10-01T12:00:00Z", now)).toMatch(/2026/);
  });
});

describe("formatNumber", () => {
  it("formats and handles missing values", () => {
    expect(formatNumber(25469)).toBe("25,469");
    expect(formatNumber(null)).toBe("—");
  });
});
