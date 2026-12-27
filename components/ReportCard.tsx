import Link from "next/link";
import type { ReportCardData } from "@/lib/library";
import { FAMILY_COLORS, type Family } from "@/lib/channels";
import { fmtInt, monthYear } from "@/lib/text";

/**
 * One report in the library. The growth curve sits where a gallery would put a screenshot: it is the
 * picture of the story, and the headline under it is the story in a line.
 */

const W = 280;
const H = 96;

function Spark({ spark }: { spark: [number, number][] }) {
  if (spark.length === 0) {
    return <div className="grid h-full place-items-center text-xs text-[var(--color-subtle)]">Too few snapshots for a curve</div>;
  }
  const pts = spark.map(([t, v]) => [8 + t * (W - 16), H - 10 - v * (H - 22)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${pts.at(-1)![0].toFixed(1)},${H - 10} L${pts[0][0].toFixed(1)},${H - 10} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="none" aria-hidden>
      <path d={area} fill="var(--color-accent)" opacity="0.08" />
      <path d={line} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function ReportCard({ card }: { card: ReportCardData }) {
  return (
    <Link
      href={`/r/${card.slug}`}
      className="group flex w-full flex-col rounded-[20px] bg-[var(--color-paper)] p-2 transition hover:bg-[#efeff1]"
    >
      <div className="h-[132px] rounded-[14px] bg-white p-3 shadow-[var(--shadow-card)] transition group-hover:shadow-[var(--shadow-raised)]">
        <Spark spark={card.spark} />
      </div>
      <div className="flex flex-1 flex-col px-2 pb-2 pt-3.5">
        <div className="flex items-center gap-2.5">
          {card.artwork ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={card.artwork} alt="" width={32} height={32} className="size-8 shrink-0 rounded-[9px] border border-[var(--color-line)]" />
          ) : (
            <div className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-[var(--color-ink)] text-[13px] font-semibold text-white">
              {card.name.charAt(0)}
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold leading-tight">{card.name}</div>
            {card.developer && <div className="truncate text-[12px] text-[var(--color-muted)]">{card.developer}</div>}
          </div>
        </div>
        <p className="mt-3 text-[14px] leading-snug text-[#3f3f46]">{card.shape}</p>
        {card.channels.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {card.channels.slice(0, 3).map((c) => (
              <li key={c.channel} className="flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-[11.5px] text-[var(--color-muted)] ring-1 ring-inset ring-[var(--color-line)]">
                <span className="size-1.5 rounded-full" style={{ background: FAMILY_COLORS[c.family as Family] }} />
                {c.label}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto flex items-center justify-between pt-3 text-[11.5px] text-[var(--color-subtle)]">
          <span className="tabular">{card.ratings !== null ? `${fmtInt(card.ratings)} ratings` : "No ratings data"}</span>
          <span>Data as of {monthYear(card.as_of)}</span>
        </div>
      </div>
    </Link>
  );
}
