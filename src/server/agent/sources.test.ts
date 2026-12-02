import { describe, expect, it } from "vitest";
import { historyFromMessages, titleFrom } from "./history";
import { SourceRegistry, stripCitationMarkers } from "./sources";

const event = (id: string, url: string | null = `https://github.com/a/b/pull/${id}`) => ({
  id,
  title: `Event ${id}`,
  url,
  repoName: "a/b",
  occurredAt: new Date("2026-11-20T00:00:00Z"),
});

describe("SourceRegistry", () => {
  it("numbers events from 1 and reuses the number for the same event", () => {
    const r = new SourceRegistry();
    expect(r.add(event("x"))).toBe(1);
    expect(r.add(event("y"))).toBe(2);
    expect(r.add(event("x"))).toBe(1);
    expect(r.size).toBe(2);
  });

  it("keeps only real citations, in order of first use, including grouped markers", () => {
    const r = new SourceRegistry();
    r.add(event("a"));
    r.add(event("b"));
    r.add(event("c"));
    const cites = r.citationsFor("Second [2], then [1, 3] and again [2]. Invented: [9] [0].");
    expect(cites.map((c) => c.n)).toEqual([2, 1, 3]);
    expect(cites[0]).toEqual({ n: 2, eventId: "b", url: "https://github.com/a/b/pull/b", title: "Event b" });
  });

  it("returns no citations when the text has none", () => {
    const r = new SourceRegistry();
    r.add(event("a"));
    expect(r.citationsFor("No refs here.")).toEqual([]);
  });
});

describe("history", () => {
  it("strips old citation markers from assistant turns only", () => {
    expect(stripCitationMarkers("Fixed it [1] and [2, 3].")).toBe("Fixed it and.");
    const turns = historyFromMessages([
      { role: "user", content: "what about [1]?" },
      { role: "assistant", content: "They merged a PR [1]." },
    ]);
    expect(turns).toEqual([
      { role: "user", parts: [{ text: "what about [1]?" }] },
      { role: "model", parts: [{ text: "They merged a PR." }] },
    ]);
  });

  it("keeps only the last 20 messages", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ role: "user" as const, content: `m${i}` }));
    const turns = historyFromMessages(rows);
    expect(turns).toHaveLength(20);
    expect(turns[0]!.parts![0]!.text).toBe("m10");
  });

  it("makes short titles", () => {
    expect(titleFrom("  hello   world ")).toBe("hello world");
    expect(titleFrom("x".repeat(100))).toHaveLength(58);
  });
});
