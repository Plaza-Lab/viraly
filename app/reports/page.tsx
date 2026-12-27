import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { Library } from "@/components/Library";
import { cardOf, loadLibrary } from "@/lib/library";

export const metadata: Metadata = {
  title: "Growth reports · viraly",
  description: "How apps got their users, rebuilt from public evidence. Every move dated and linked.",
};

/** The library: every published report, prerendered from `published/` at build time. */
export default function ReportsPage() {
  const cards = loadLibrary().map(cardOf);
  return (
    <>
      <TopBar />
      <main className="min-h-screen bg-white">
        <div className="mx-auto max-w-6xl px-4 pb-24 pt-12 sm:px-6 sm:pt-16">
        <h1 className="text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[44px]">Growth reports</h1>
        <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-[var(--color-muted)]">
          How {cards.length} apps got their users, rebuilt from public evidence. Every move is dated and links to
          the page it came from.
        </p>
        <div className="mt-10">
          <Library cards={cards} />
        </div>
        </div>
      </main>
    </>
  );
}
