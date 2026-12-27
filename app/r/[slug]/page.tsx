import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { findReport, loadLibrary } from "@/lib/library";
import { ReportView } from "@/components/ReportView";
import { TopBar } from "@/components/TopBar";

/**
 * A report at its own address. Every published report (`published/`, written by `npm run publish`)
 * is prerendered at build time with no database, worker or network. HabitKit is the recorded demo
 * crawl until a newer crawl of it is published (`lib/library.ts`).
 */
function reportFor(slug: string) {
  return findReport(slug);
}

export const dynamicParams = false;

export function generateStaticParams() {
  return loadLibrary().map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const r = reportFor(slug);
  return r ? { title: `${r.app.name} — growth report · viraly`, description: r.answer.shape } : {};
}

export default async function ReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const report = reportFor(slug);
  if (!report) notFound();

  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6 sm:pt-10">
        <ReportView report={report} />
      </main>
    </>
  );
}
