import { Fragment, type ReactNode } from "react";
import type { ChatCitation } from "@/lib/api-types";

// Renders an assistant answer safely: no HTML is ever injected. Supports
// paragraphs, "- " bullet lists, **bold**, and [n] citation markers, which
// become links to the cited GitHub commit/PR/issue. Unknown numbers stay text.

function renderInline(text: string, citations: Map<number, ChatCitation>, keyPrefix: string): ReactNode[] {
  // Split on **bold** and [1] / [1, 2] markers, keeping the delimiters.
  const tokens = text.split(/(\*\*[^*]+\*\*|\[\d+(?:\s*,\s*\d+)*\])/g);
  return tokens.map((token, i) => {
    const key = `${keyPrefix}-${i}`;
    if (/^\*\*[^*]+\*\*$/.test(token)) return <strong key={key}>{token.slice(2, -2)}</strong>;
    const refs = /^\[(\d+(?:\s*,\s*\d+)*)\]$/.exec(token);
    if (refs) {
      const numbers = refs[1]!.split(",").map((n) => Number(n.trim()));
      if (numbers.every((n) => citations.has(n))) {
        return (
          <sup key={key} className="ml-0.5">
            {numbers.map((n, j) => {
              const c = citations.get(n)!;
              return (
                <Fragment key={n}>
                  {j > 0 && ","}
                  {c.url ? (
                    <a href={c.url} target="_blank" rel="noopener noreferrer" title={c.title} className="font-medium text-sky-700 hover:underline dark:text-sky-400">
                      [{n}]
                    </a>
                  ) : (
                    <span title={c.title}>[{n}]</span>
                  )}
                </Fragment>
              );
            })}
          </sup>
        );
      }
    }
    return <Fragment key={key}>{token}</Fragment>;
  });
}

export function MessageContent({ text, citations }: { text: string; citations: ChatCitation[] }) {
  const byNumber = new Map(citations.map((c) => [c.n, c]));
  const blocks: ReactNode[] = [];
  let list: string[] = [];

  const flushList = () => {
    if (list.length === 0) return;
    const items = list;
    blocks.push(
      <ul key={`ul-${blocks.length}`} className="my-1 list-disc space-y-1 pl-5">
        {items.map((item, i) => <li key={i}>{renderInline(item, byNumber, `li-${blocks.length}-${i}`)}</li>)}
      </ul>,
    );
    list = [];
  };

  text.split("\n").forEach((line, i) => {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      list.push(bullet[1]!);
      return;
    }
    flushList();
    if (line.trim()) blocks.push(<p key={`p-${i}`} className="my-1">{renderInline(line, byNumber, `p-${i}`)}</p>);
  });
  flushList();

  return <div className="text-sm leading-relaxed">{blocks}</div>;
}

export function CitationList({ citations }: { citations: ChatCitation[] }) {
  if (citations.length === 0) return null;
  return (
    <ol className="mt-3 space-y-1 border-t border-zinc-200 pt-2 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
      {citations.map((c) => (
        <li key={c.n} className="flex gap-1.5">
          <span className="tabular-nums">[{c.n}]</span>
          {c.url ? (
            <a href={c.url} target="_blank" rel="noopener noreferrer" className="truncate hover:underline">{c.title}</a>
          ) : (
            <span className="truncate">{c.title}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
