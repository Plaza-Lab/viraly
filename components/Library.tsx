"use client";

import { useMemo, useState } from "react";
import type { ReportCardData } from "@/lib/library";
import { ReportCard } from "./ReportCard";

/**
 * The library grid with its two controls: how to sort, and which channel to show. Everything is
 * already on the page; this only reorders and hides cards.
 */

const SORTS = {
  growth: { label: "Fastest growth", by: (a: ReportCardData, b: ReportCardData) => (b.multiple ?? -1) - (a.multiple ?? -1) },
  ratings: { label: "Most ratings", by: (a: ReportCardData, b: ReportCardData) => (b.ratings ?? -1) - (a.ratings ?? -1) },
  name: { label: "A–Z", by: (a: ReportCardData, b: ReportCardData) => a.name.localeCompare(b.name) },
} as const;

export function Library({ cards }: { cards: ReportCardData[] }) {
  const [sort, setSort] = useState<keyof typeof SORTS>("growth");
  const [channel, setChannel] = useState<string | null>(null);

  // Channels worth filtering by: ones at least two reports share, most common first.
  const channels = useMemo(() => {
    const n = new Map<string, { label: string; count: number }>();
    for (const c of cards) for (const ch of c.channels) n.set(ch.channel, { label: ch.label, count: (n.get(ch.channel)?.count ?? 0) + 1 });
    return [...n].filter(([, v]) => v.count >= 2).sort((a, b) => b[1].count - a[1].count);
  }, [cards]);

  const shown = cards.filter((c) => !channel || c.channels.some((ch) => ch.channel === channel)).sort(SORTS[sort].by);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)] pb-3">
        <div className="flex gap-4 text-[13px]">
          {Object.entries(SORTS).map(([k, s]) => (
            <button
              key={k}
              onClick={() => setSort(k as keyof typeof SORTS)}
              className={`-mb-[13px] border-b pb-3 transition ${sort === k ? "border-[var(--color-ink)] font-medium text-[var(--color-ink)]" : "border-transparent text-[var(--color-muted)] hover:text-[var(--color-ink)]"}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        {channels.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
            <span className="mr-1 text-[var(--color-muted)]">Grew with</span>
            <Pill on={channel === null} onClick={() => setChannel(null)}>
              Any
            </Pill>
            {channels.map(([id, v]) => (
              <Pill key={id} on={channel === id} onClick={() => setChannel(channel === id ? null : id)}>
                {v.label} <span className="opacity-50">{v.count}</span>
              </Pill>
            ))}
          </div>
        )}
      </div>

      <ul className="mt-6 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((c) => (
          <li key={c.slug} className="flex">
            <div className="flex w-full">
              <ReportCard card={c} />
            </div>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="mt-10 text-center text-sm text-[var(--color-muted)]">No reports match.</p>}
    </div>
  );
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-2.5 py-1 transition ${on ? "bg-[var(--color-ink)] text-white" : "bg-[var(--color-paper)] text-[var(--color-ink)] hover:bg-[#ececef]"}`}
    >
      {children}
    </button>
  );
}
