import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { COMMUNITY_RULES_DOC } from "@/content/docs/community-rules";
import { ELITMUS_DATA_DOC } from "@/content/docs/elitmus-data";
import { GRIEVANCE_DOC } from "@/content/docs/grievance";
import { PRIVACY_DOC } from "@/content/docs/privacy";
import { SAFETY_DOC } from "@/content/docs/safety";
import { TERMS_DOC } from "@/content/docs/terms";
import type { Doc } from "@/content/docs/types";

/**
 * The rules and policy pages: privacy, terms, community rules, complaints,
 * meeting safely, and what may cross from eLitmus. Each is a plain object in
 * src/content/docs, so one page renders all six, and each number a page
 * states is read from the same rules the server enforces.
 */
const DOCS: readonly Doc[] = [PRIVACY_DOC, TERMS_DOC, COMMUNITY_RULES_DOC, GRIEVANCE_DOC, SAFETY_DOC, ELITMUS_DATA_DOC];

function findDoc(slug: string): Doc | undefined {
  return DOCS.find((doc) => doc.slug === slug);
}

export function generateStaticParams() {
  return DOCS.map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata(props: PageProps<"/legal/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  return { title: findDoc(slug)?.title ?? "Not here" };
}

export default function LegalPage(props: PageProps<"/legal/[slug]">) {
  return (
    <Suspense fallback={<SheetSkeleton lines={10} />}>
      <LegalDoc params={props.params} />
    </Suspense>
  );
}

async function LegalDoc({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = findDoc(slug);
  if (!doc) notFound();
  const others = DOCS.filter((other) => other.slug !== doc.slug);

  return (
    <article>
      {/* PageTitle's look, with the date between the title and the summary. */}
      <header className="mb-6">
        <h1 className="text-[1.75rem] sm:text-[2.125rem]">{doc.title}</h1>
        <p className="pencil mt-1">Updated {doc.updated}</p>
        <p className="mt-3 max-w-[38rem] text-ink-soft">{doc.summary}</p>
      </header>

      <Sheet className="px-4 py-5 sm:px-6">
        <div className="max-w-[36rem] space-y-8">
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-[1.375rem]">{section.heading}</h2>
              <div className="mt-2 space-y-3">
                {section.paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
              {section.bullets && section.bullets.length > 0 ? (
                <ul className="mt-3 list-disc space-y-1.5 pl-5 marker:text-graphite">
                  {section.bullets.map((bullet, index) => (
                    <li key={index}>{bullet}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      </Sheet>

      <nav aria-labelledby="other-pages" className="mt-8">
        <h2 id="other-pages" className="mb-2 text-[1.25rem]">
          The other rules and policies
        </h2>
        <ul className="space-y-1.5">
          {others.map((other) => (
            <li key={other.slug}>
              <Link href={`/legal/${other.slug}`} className="link">
                {other.title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </article>
  );
}
