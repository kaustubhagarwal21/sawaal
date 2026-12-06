import { z } from "zod";

import { INTENTS } from "@/config/options";
import { FAIR_DRAW_HOURS, FAIR_DRAW_SIZE, MIN_AGE } from "@/config/rules";
import type { QuestionCard } from "@/content/question-cards";
import type { WhoMayAnswer } from "@/lib/eligibility";
import type { QuestionInput } from "@/server/questions";

import { OWN_CHOICE } from "./writing";

/**
 * The rules of the ask screen that are not about how it looks: the order of
 * the cards, reading the form she sends, and how the number of people who
 * could answer is put into words.
 */

/** The starter cards first, in the order given, then the rest of the library in its own order. */
export function cardsInOrder(
  cards: readonly QuestionCard[],
  starterIds: readonly string[],
): { starter: QuestionCard[]; more: QuestionCard[] } {
  const starter = starterIds
    .map((id) => cards.find((card) => card.id === id))
    .filter((card): card is QuestionCard => card !== undefined);
  const more = cards.filter((card) => !starterIds.includes(card.id));
  return { starter, more };
}

function textOf(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * An empty box is "not given", not zero: Number("") is 0, which would come
 * back as "the youngest age you can choose is 18" when she left it blank.
 */
function wholeNumberOf(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

export type ReadQuestion = { ok: true; input: QuestionInput } | { ok: false; message: string };

/**
 * Turns the ask form into what `postQuestion` takes. Only a missing choice is
 * refused here; everything else (the length of her words, the ages, a card
 * that no longer exists) is checked by the server, whose sentences are shown
 * as they are.
 */
export function readQuestionForm(formData: FormData): ReadQuestion {
  const choice = textOf(formData, "question");
  if (choice === "") return { ok: false, message: "Choose one of the questions, or write your own." };
  const ownWords = choice === OWN_CHOICE;
  return {
    ok: true,
    input: {
      cardId: ownWords ? null : choice,
      text: ownWords ? textOf(formData, "questionText") : null,
      minAge: wholeNumberOf(textOf(formData, "minAge")),
      maxAge: wholeNumberOf(textOf(formData, "maxAge")),
      intents: formData.getAll("intents").filter((value): value is string => typeof value === "string"),
      requireSharedLanguage: formData.get("requireSharedLanguage") === "on",
      requireSameHomeState: formData.get("requireSameHomeState") === "on",
      showLanguagesInStub: formData.get("showLanguagesInStub") === "on",
    },
  };
}

/** What the screen sends while she changes her choices. Anything else is ignored rather than counted. */
const FiltersInput = z
  .object({
    minAge: z.int().min(MIN_AGE),
    maxAge: z.int(),
    intents: z.array(z.enum(INTENTS)),
    requireSharedLanguage: z.boolean(),
    requireSameHomeState: z.boolean(),
  })
  .refine((filters) => filters.maxAge >= filters.minAge);

/** The "who may answer" choices from the screen, or null while they are incomplete or make no sense. */
export function readFilters(input: unknown): WhoMayAnswer | null {
  const parsed = FiltersInput.safeParse(input);
  return parsed.success ? parsed.data : null;
}

/**
 * How many people could answer, said only coarsely.
 *
 * An exact live count would let an asker learn about individuals: narrow the
 * ages and conditions until the number moves by one, and she knows that a
 * man of that age from that state exists, and what he is looking for. Two
 * bands, split at the size of the fair draw, say what she needs to know (will
 * the question reach enough people?) and very little more. The exact number
 * never leaves the server.
 */
export function eligibleSentence(count: number): string {
  if (count < FAIR_DRAW_SIZE) {
    return (
      `Fewer than ${FAIR_DRAW_SIZE} people fit these choices at the moment, so answers may be slow to come. ` +
      "A wider age range or fewer conditions would help."
    );
  }
  return (
    `At least ${FAIR_DRAW_SIZE} people fit these choices. For its first ${FAIR_DRAW_HOURS} hours your question ` +
    `goes to the ${FAIR_DRAW_SIZE} of them who have been read least lately, then to everyone who fits.`
  );
}
