export type EmbeddableEvent = {
  type: string;
  repo_name: string;
  title: string;
  body: string | null;
  occurred_at: Date;
};

const MAX_EMBED_CHARS = 2000;

export function eventEmbeddingText(e: EmbeddableEvent): string {
  const header = `${e.title} (${e.type} in ${e.repo_name} on ${e.occurred_at.toISOString().slice(0, 10)})`;
  const text = e.body ? `${header}\n${e.body}` : header;
  return text.length > MAX_EMBED_CHARS ? text.slice(0, MAX_EMBED_CHARS) : text;
}
