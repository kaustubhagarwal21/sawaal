import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Highlight } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { DECISIONS, type Confidence, type Decision, type Evidence } from "@/content/decisions";

export const metadata: Metadata = { title: "Why it works this way" };

/** What each level of confidence means, in the words of the evidence list's own rule. */
const CONFIDENCE_MEANS: Record<Confidence, string> = {
  high: "a primary source, or several reputable ones",
  medium: "one reputable secondary source",
  low: "an estimate, or a weak source",
};

/**
 * The reasoning behind the product, decision by decision.
 *
 * The features are the easy part to copy; the reasons, the evidence and the
 * measurement that would prove each one wrong are what a reader needs to
 * judge it. The content lives in src/content/decisions.ts, where every
 * figure is written once, with its caveat beside it.
 */
export default function WhyPage() {
  return (
    <div>
      <PageTitle title="Why it works this way">
        This page exists because the reasoning matters more than the features.
      </PageTitle>
      <p className="max-w-[36rem] text-ink-soft">
        Each decision below says what was decided and why, the evidence with its source and how far to trust it, what
        was turned down, the assumption it rests on and, where there is one, the number that would prove it wrong.
      </p>

      <nav aria-labelledby="contents" className="mt-8">
        <h2 id="contents" className="mb-3 text-[1.375rem]">
          Contents
        </h2>
        <ul className="space-y-1.5">
          {DECISIONS.map((decision) => (
            <li key={decision.id}>
              <a href={`#${decision.id}`} className="link">
                {decision.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-10 space-y-8">
        {DECISIONS.map((decision) => (
          <DecisionSheet key={decision.id} decision={decision} />
        ))}
      </div>

      <p className="mt-10 max-w-[36rem]">
        The figures these decisions produce are published as they happen:{" "}
        <Link href="/board" className="link">
          see the numbers
        </Link>
        .
      </p>
    </div>
  );
}

function DecisionSheet({ decision }: { decision: Decision }) {
  return (
    <div id={decision.id} className="scroll-mt-6">
      <Sheet as="article" className="px-4 py-5 sm:px-6">
        <h2 className="text-[1.5rem]">{decision.title}</h2>
        <dl className="mt-4 max-w-[36rem] space-y-5">
          <Part label="What was decided">
            <p>{decision.decision}</p>
          </Part>
          <Part label="Why">
            <p>{decision.why}</p>
          </Part>
          <Part label="Evidence">
            {decision.evidence.length === 0 ? (
              <p className="text-ink-soft">None to cite. The assumption below says so.</p>
            ) : (
              <ul className="divide-y divide-rule-faint">
                {decision.evidence.map((item) => (
                  <EvidenceItem key={item.claim} item={item} />
                ))}
              </ul>
            )}
          </Part>
          {decision.rejected.length > 0 ? (
            <Part label="Turned down">
              <ul className="space-y-2">
                {decision.rejected.map((option) => (
                  <li key={option.option}>
                    <span className="font-medium text-ink">{option.option}.</span>{" "}
                    <span className="text-ink-soft">{option.reason}</span>
                  </li>
                ))}
              </ul>
            </Part>
          ) : null}
          <Part label="What it assumes">
            <p>{decision.assumption}</p>
          </Part>
          {decision.killLine ? (
            <Part label="What would prove it wrong">
              <p>
                <Highlight>{decision.killLine}</Highlight>
              </p>
            </Part>
          ) : null}
        </dl>
      </Sheet>
    </div>
  );
}

/** One part of a decision, with its label set quietly above it. */
function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="pencil">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}

function EvidenceItem({ item }: { item: Evidence }) {
  return (
    <li className="py-2 first:pt-0 last:pb-0">
      <p>{item.claim}</p>
      <p className="pencil mt-1">
        {item.url ? (
          <a href={item.url} className="link" rel="noreferrer">
            {item.source}
          </a>
        ) : (
          item.source
        )}
        . Confidence {item.confidence}: {CONFIDENCE_MEANS[item.confidence]}.
      </p>
    </li>
  );
}
