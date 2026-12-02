import { describe, expect, it } from "vitest";
import { eventEmbeddingText } from "./embed-text";
import { buildKeywordSearchQuery, buildSimilaritySearchQuery, escapeLike, keywordsFrom, toVectorLiteral } from "./search-query";

const vec = (fill = 0.5) => new Array(768).fill(fill);
const USER = "11111111-1111-4111-8111-111111111111";

/** Highest $n placeholder used in SQL text. */
const maxPlaceholder = (sql: string) => Math.max(...[...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));

describe("toVectorLiteral", () => {
  it("formats a 768-dim vector", () => {
    expect(toVectorLiteral(vec(0.25))).toMatch(/^\[0\.25(,0\.25){767}\]$/);
  });

  it("rejects wrong sizes and non-finite values", () => {
    expect(() => toVectorLiteral([1, 2, 3])).toThrow(/768/);
    const bad = vec();
    bad[5] = Number.NaN;
    expect(() => toVectorLiteral(bad)).toThrow(/non-finite/);
  });
});

describe("buildSimilaritySearchQuery", () => {
  it("always scopes to the user and orders by cosine distance", () => {
    const q = buildSimilaritySearchQuery(vec(), { userId: USER });
    expect(q.text).toContain("e.user_id = $2");
    expect(q.text).toContain("ORDER BY e.embedding <=> $1::vector");
    expect(q.text).toContain("e.embedding IS NOT NULL");
    expect(q.values[1]).toBe(USER);
    expect(q.values).toHaveLength(maxPlaceholder(q.text));
    expect(q.values.at(-1)).toBe(8); // default limit
  });

  it("adds profile and date filters as parameters", () => {
    const since = new Date("2026-11-01T00:00:00Z");
    const q = buildSimilaritySearchQuery(vec(), { userId: USER, profileIds: ["p1", "p2"], since, limit: 5 });
    expect(q.text).toContain("e.profile_id = ANY($3::uuid[])");
    expect(q.text).toContain("e.occurred_at >= $4::timestamptz");
    expect(q.values).toEqual([expect.any(String), USER, ["p1", "p2"], since.toISOString(), 5]);
  });

  it("clamps the limit", () => {
    expect(buildSimilaritySearchQuery(vec(), { userId: USER, limit: 1000 }).values.at(-1)).toBe(25);
    expect(buildSimilaritySearchQuery(vec(), { userId: USER, limit: 0 }).values.at(-1)).toBe(1);
  });

  it("never puts user input in the SQL text", () => {
    const q = buildSimilaritySearchQuery(vec(), { userId: "x'; DROP TABLE users; --" });
    expect(q.text).not.toContain("DROP TABLE");
  });
});

describe("keyword fallback", () => {
  it("extracts useful keywords", () => {
    expect(keywordsFrom("What did she work on in eslint-plugin-unicorn last week?")).toEqual(["she", "eslint-plugin-unicorn"]);
    expect(keywordsFrom("?? !!")).toEqual([]);
  });

  it("escapes LIKE wildcards", () => {
    expect(escapeLike("100%_done\\")).toBe("100\\%\\_done\\\\");
  });

  it("builds a parameterized ILIKE query, or null without keywords", () => {
    const q = buildKeywordSearchQuery("parser 50%", { userId: USER })!;
    expect(q.text).toContain("ILIKE ANY ($2::text[])");
    expect(q.values[1]).toEqual(["%parser%"]);
    expect(q.values).toHaveLength(maxPlaceholder(q.text));
    expect(buildKeywordSearchQuery("a b", { userId: USER })).toBeNull();
  });
});

describe("eventEmbeddingText", () => {
  it("combines title, type, repo, date and body", () => {
    const text = eventEmbeddingText({ type: "push", repo_name: "a/b", title: "Pushed 1 commit", body: "fix parser", occurred_at: new Date("2026-11-20T00:00:00Z") });
    expect(text).toBe("Pushed 1 commit (push in a/b on 2026-11-20)\nfix parser");
  });

  it("caps very long text", () => {
    const text = eventEmbeddingText({ type: "issue", repo_name: "a/b", title: "t", body: "x".repeat(5000), occurred_at: new Date() });
    expect(text.length).toBe(2000);
  });
});
