import type { Citation } from "@/server/db/types";

export type SourceEvent = { id: string; title: string; url: string | null; repoName: string; occurredAt: Date };

export class SourceRegistry {
  private byEventId = new Map<string, number>();
  private sources: (Citation & { repoName: string; occurredAt: string })[] = [];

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

  all(): { ref: number; title: string; url: string | null; repo: string; date: string }[] {
    return this.sources.map((s) => ({ ref: s.n, title: s.title, url: s.url, repo: s.repoName, date: s.occurredAt.slice(0, 10) }));
  }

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

export function stripCitationMarkers(text: string): string {
  return text.replace(/\s?\[\d+(?:\s*,\s*\d+)*\]/g, "");
}
