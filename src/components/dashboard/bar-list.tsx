// Horizontal bar list: a label and value in text colors, with a thin bar
// showing the size relative to the largest item. Used for top repos and
// languages. Values are always printed, so nothing depends on color alone.

type Item = { label: string; value: number; href?: string };

export function BarList({ items, unit, empty }: { items: Item[]; unit: string; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-zinc-500 dark:text-zinc-400">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value));

  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.label} title={`${item.label}: ${item.value} ${unit}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            {item.href ? (
              <a href={item.href} target="_blank" rel="noopener noreferrer" className="truncate hover:underline">
                {item.label}
              </a>
            ) : (
              <span className="truncate">{item.label}</span>
            )}
            <span className="shrink-0 tabular-nums text-zinc-500 dark:text-zinc-400">{item.value}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800" aria-hidden="true">
            <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: "var(--chart-bar)" }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
