"use client";

import { useEffect, useRef, useState } from "react";
import { weekLabel } from "@/lib/format";

type Week = { week: string; count: number };

// Plain-SVG bar chart of events per week. One series, so no legend: the card
// title names it. Hovering (or focusing) a bar shows a tooltip; a table view is
// available for screen readers and anyone who prefers numbers.

const H = 200; // chart height in px
const PAD = { top: 12, right: 8, bottom: 24, left: 32 };
const FONT = 11;

/** Width of an element in px, kept up to date as the layout changes. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number | null] {
  const ref = useRef<T>(null);
  // null until measured, so the chart never forces its container wider than the screen.
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry!.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
const RADIUS = 4;

/** Rounds the max up to a tidy axis value (e.g. 93 -> 100, 7 -> 8). */
function niceMax(max: number): number {
  if (max <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s * 4 >= max) ?? magnitude * 10;
  return step * 4;
}

/** A bar with rounded top corners and a flat bottom on the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(RADIUS, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

export function WeeklyChart({ weeks }: { weeks: Week[] }) {
  const [active, setActive] = useState<number | null>(null);
  // Drawn at the container's real pixel width so text stays readable on phones.
  const [containerRef, measured] = useWidth<HTMLDivElement>();
  const W = measured ?? 0;

  const max = niceMax(Math.max(0, ...weeks.map((w) => w.count)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(1, weeks.length);
  const barW = Math.min(28, slot * 0.6);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const total = weeks.reduce((sum, w) => sum + w.count, 0);
  const activeWeek = active === null ? null : weeks[active];
  // Label every week if there is room, otherwise every 2nd or 3rd (always the latest).
  const labelEvery = slot >= 56 ? 1 : slot >= 30 ? 2 : 3;

  return (
    <div className="relative w-full min-w-0" ref={containerRef} style={{ minHeight: H }}>
      {measured !== null && (
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block"
        role="img"
        aria-label={`Events per week for the last ${weeks.length} weeks, ${total} in total.`}
        onMouseLeave={() => setActive(null)}
      >
        {/* Gridlines and y-axis labels (recessive) */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"} strokeWidth={1} />
            <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={FONT} fill="var(--chart-ink-secondary)" style={{ fontVariantNumeric: "tabular-nums" }}>
              {t}
            </text>
          </g>
        ))}

        {weeks.map((w, i) => {
          const cx = PAD.left + slot * i + slot / 2;
          const h = Math.max(0, plotH * (w.count / max));
          const showLabel = (weeks.length - 1 - i) % labelEvery === 0;
          return (
            <g key={w.week}>
              {h > 0 && (
                <path d={barPath(cx - barW / 2, y(w.count), barW, h)} fill="var(--chart-bar)" opacity={active === null || active === i ? 1 : 0.45} />
              )}
              {showLabel && (
                <text x={cx} y={H - 8} textAnchor="middle" fontSize={FONT} fill="var(--chart-ink-secondary)">
                  {weekLabel(w.week)}
                </text>
              )}
              {/* Invisible hit area, the full column height and width. */}
              <rect
                x={PAD.left + slot * i}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`Week of ${weekLabel(w.week)}: ${w.count} events`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              />
            </g>
          );
        })}
      </svg>
      )}

      {activeWeek && active !== null && W > 0 && (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs shadow-sm dark:border-zinc-700 dark:bg-zinc-900"
          style={{ left: `${((PAD.left + slot * active + slot / 2) / W) * 100}%` }}
        >
          <div className="text-zinc-500 dark:text-zinc-400">Week of {weekLabel(activeWeek.week)}</div>
          <div className="font-medium tabular-nums">{activeWeek.count} events</div>
        </div>
      )}

      <details className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        <summary className="cursor-pointer select-none">Show as table</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <thead>
            <tr><th className="font-medium">Week of</th><th className="text-right font-medium">Events</th></tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.week}><td>{weekLabel(w.week)}</td><td className="text-right">{w.count}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
