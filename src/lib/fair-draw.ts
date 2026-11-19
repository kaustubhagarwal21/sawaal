/**
 * Two small pieces of deliberate fairness.
 *
 * 1. The fair draw decides who is offered a new question first: the people
 *    whose answers have been read least lately. Without it, whoever is online
 *    most would take every place and the same few would always be read.
 *
 * 2. The reading order decides the order in which the asker sees answers.
 *    People are less likely to accept each later option they look at, so the
 *    order must not depend on who answered first.
 *
 * Both need a "random" order that is nevertheless the same every time it is
 * computed (so a page reload shows the same order, and a test can check it).
 * A hash of the ids involved gives exactly that.
 */

/** FNV-1a: a tiny, well-known hash. Good enough to shuffle with; not for security. */
export function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export type DrawCandidate = {
  id: string;
  /** How many of this person's answers were read in the lookback period. */
  recentReads: number;
};

/**
 * Returns the ids of the people to offer a question to first: fewest recent
 * reads first, ties broken by a hash so that no one is favoured by their name
 * or sign-up date, and a different person wins the tie on each question.
 */
export function fairDraw(candidates: readonly DrawCandidate[], questionId: string, size: number): string[] {
  return [...candidates]
    .sort((a, b) => {
      if (a.recentReads !== b.recentReads) return a.recentReads - b.recentReads;
      return stableHash(`${questionId}:${a.id}`) - stableHash(`${questionId}:${b.id}`);
    })
    .slice(0, size)
    .map((candidate) => candidate.id);
}

/** The order in which the asker reads the answers to one question. Stable for her, different per question. */
export function readingOrder<T extends { id: string }>(answers: readonly T[], questionId: string): T[] {
  return [...answers].sort(
    (a, b) => stableHash(`${questionId}:${a.id}`) - stableHash(`${questionId}:${b.id}`),
  );
}
