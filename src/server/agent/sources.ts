// Numbered sources for citations.
//
// Every event a tool returns to the model is registered here and gets a number
// ("ref"). The model cites sources as [1], [2]... in its answer. After the
// answer is complete, we keep only the numbers that really exist, so the model
// cannot invent a citation or a URL: links always come from our database.

import type { Citation } from "@/server/db/types";

export type SourceEvent = { id: string; title: string; url: string | null; repoName: string; occurredAt: Date };

export class SourceRegistry {
  private byEventId = new Map<string, number>();
  private sources: (Citation & { repoName: string; occurredAt: string })[] = [];

  /** Returns the ref number for an event, registering it on first sight. */
  add(e: SourceEvent): number {
    const existing = this.byEventId.get(e.id);
    if (existing) return existing;
    const n = this.sources.length + 1;
    this.byEventId.set(e.id, n);
    this.sources.push({ n, eventId: e.id, url: e.url, title: e.title, repoName: e.repoName, occurredAt: e.occurredAt.toISOString() });
    return n;
  }

  get size(): number {
    return this.sources.length;
  }

  /** Every registered source (used by the MCP server, whose clients cite by URL). */
  all(): { ref: number; title: string; url: string | null; repo: string; date: string }[] {
    return this.sources.map((s) => ({ ref: s.n, title: s.title, url: s.url, repo: s.repoName, date: s.occurredAt.slice(0, 10) }));
  }

  /**
   * The citations actually used in `text`, in order of first appearance.
   * Accepts [3] and grouped forms like [1, 3] or [1][2]; unknown numbers are ignored.
   */
  citationsFor(text: string): Citation[] {
    const used: number[] = [];
    for (const group of text.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
      for (const part of group[1]!.split(",")) {
        const n = Number(part.trim());
        if (n >= 1 && n <= this.sources.length && !used.includes(n)) used.push(n);
      }
    }
    return used.map((n) => {
      const s = this.sources[n - 1]!;
      return { n: s.n, eventId: s.eventId, url: s.url, title: s.title };
    });
  }
}

/** Removes [n] markers, e.g. from older answers sent back as history (their numbers belonged to an earlier turn). */
export function stripCitationMarkers(text: string): string {
  return text.replace(/\s?\[\d+(?:\s*,\s*\d+)*\]/g, "");
}
