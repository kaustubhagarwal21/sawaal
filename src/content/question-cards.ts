/**
 * The question library.
 *
 * Writing a good question is a craft: it has to be easy to ask, hard to
 * answer with a platitude, and revealing in a few lines. Every card here asks
 * for something specific from the answerer's own life (a person, a day, a
 * meal, a mistake) and not for an opinion, because opinions are the easiest
 * thing in the world to copy.
 *
 * An asker can also write her own question. The library exists so that
 * asking never has to start from a blank page.
 */

export type QuestionCard = {
  id: string;
  /** The question, in the asker's voice. */
  text: string;
  /** A nudge shown to the person answering. */
  hint: string;
};

export const QUESTION_CARDS: readonly QuestionCard[] = [
  {
    id: "last-sunday",
    text: "Walk me through your last Sunday, honestly, from waking up to going to sleep.",
    hint: "The real one, not the one you would like to have had.",
  },
  {
    id: "money-home",
    text: "What did you learn about money from the home you grew up in? Give me one real example.",
    hint: "A moment you remember, not a principle.",
  },
  {
    id: "first-month-here",
    text: "What is the kindest thing someone did for you in your first month in this city?",
    hint: "Who was it, and what did they actually do?",
  },
  {
    id: "other-city",
    text: "I get an offer I really want in another city. You are happy where you are. What do you say to me that evening?",
    hint: "Say what you would really say, not what sounds generous.",
  },
  {
    id: "who-you-call",
    text: "The last time something went properly wrong, who did you call first, and why them?",
    hint: "Tell her what had gone wrong.",
  },
  {
    id: "parents-disagree",
    text: "Your parents and I disagree about something that matters to me. What do you actually do?",
    hint: "Think of a real disagreement at home and how you handled it.",
  },
  {
    id: "unasked-chore",
    text: "What is one thing you do for the people you live with that nobody asked you to do?",
    hint: "Small and true beats big and vague.",
  },
  {
    id: "hard-to-live-with",
    text: "What would your flatmate or closest friend say is the hardest thing about living with you?",
    hint: "The thing they would say, not the thing you wish they would say.",
  },
  {
    id: "one-dish",
    text: "Tell me about one dish you can cook properly. Who taught you, and when did you last make it?",
    hint: "If the honest answer is Maggi, say how you make it.",
  },
  {
    id: "changed-mind",
    text: "What is something you changed your mind about in the last two years? What changed it?",
    hint: "Name the moment or the person.",
  },
  {
    id: "miss-from-home",
    text: "What is one thing from home that this city cannot give you?",
    hint: "A place, a sound, a person, a food.",
  },
  {
    id: "last-apology",
    text: "When did you last apologise to someone? What was it for?",
    hint: "Recent and specific.",
  },
];

/** The three cards a new asker is shown first. The demo personas have their best answers for these. */
export const STARTER_CARD_IDS: readonly string[] = ["last-sunday", "money-home", "first-month-here"];

export function findCard(id: string | null | undefined): QuestionCard | undefined {
  return QUESTION_CARDS.find((card) => card.id === id);
}

/**
 * Ready-made follow-ups. On an answer she has kept, the asker may send one
 * follow-up while still unseen: whether he can carry on is a better test than
 * the first answer alone.
 */
export const FOLLOWUP_PRESETS: readonly string[] = [
  "Tell me a little more about that.",
  "What happened next?",
  "Why does that matter to you?",
  "What would you do differently now?",
];
