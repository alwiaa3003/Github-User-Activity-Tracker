import { describe, expect, it } from "vitest";
import { chatLimitMessage, checkChatLimit, checkProfileLimit, limitsFor, nextUtcMidnight, profileLimitMessage } from "./plans";

describe("plan limits", () => {
  it("free = 5 profiles and 20 chat messages per day", () => {
    expect(limitsFor("free")).toEqual({ profiles: 5, chatMessagesPerDay: 20 });
  });

  it("pro is more generous than free", () => {
    expect(limitsFor("pro").profiles).toBeGreaterThan(limitsFor("free").profiles);
    expect(limitsFor("pro").chatMessagesPerDay).toBeGreaterThan(limitsFor("free").chatMessagesPerDay);
  });

  it("unknown plans fall back to free", () => {
    expect(limitsFor("enterprise" as never)).toEqual(limitsFor("free"));
  });

  it("allows profiles up to the limit, then blocks", () => {
    expect(checkProfileLimit("free", 0)).toEqual({ allowed: true, used: 0, limit: 5 });
    expect(checkProfileLimit("free", 4).allowed).toBe(true);
    expect(checkProfileLimit("free", 5).allowed).toBe(false);
    expect(checkProfileLimit("pro", 5).allowed).toBe(true);
  });

  it("allows chat messages up to the daily limit, then blocks", () => {
    expect(checkChatLimit("free", 19).allowed).toBe(true);
    expect(checkChatLimit("free", 20)).toEqual({ allowed: false, used: 20, limit: 20 });
    expect(checkChatLimit("pro", 20).allowed).toBe(true);
  });

  it("explains limits in plain words", () => {
    expect(profileLimitMessage("free")).toMatch(/up to 5 profiles.*upgrade/);
    expect(chatLimitMessage("free")).toMatch(/all 20 chat messages.*midnight UTC/);
    expect(chatLimitMessage("pro")).not.toMatch(/upgrade/);
  });
});

describe("nextUtcMidnight", () => {
  it("is the start of the next UTC day", () => {
    expect(nextUtcMidnight(new Date("2026-12-02T23:59:59Z")).toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(nextUtcMidnight(new Date("2026-12-31T00:00:00Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});
