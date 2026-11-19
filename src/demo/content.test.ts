import { describe, expect, it } from "vitest";

import { HOME_STATES, INTENTS, LANGUAGES } from "@/config/options";
import { ABOUT_MAX_CHARS, ANSWER_MAX_CHARS, MESSAGE_MAX_CHARS, OPENING_LINE_MAX_CHARS } from "@/config/rules";
import { QUESTION_CARDS } from "@/content/question-cards";
import { checkAnswerText, findContactDetails } from "@/lib/text-checks";

import { ANSWER_BANK, CARD_KEYWORDS, STOCK_ANSWERS } from "./answer-bank";
import { ANSWERER_CHAT, ASKER_CHAT, CONSIDERED_ANSWER_HINTS } from "./chat-lines";
import { EVALUATORS, NAMED_ANSWERERS, NAMED_ASKERS, type Persona } from "./personas";

/**
 * The demo content is data written by hand, and the demo depends on its
 * shape: eight answers of mixed quality only arrive if every card really has
 * them. These tests fail when an edit to the content breaks one of the rules
 * it was written to.
 *
 * Most tests gather every breach into a list and expect the list to be
 * empty, so that a failure names each offending line and not just the first.
 */

// The shape of a seeded answer. These describe the demo content only; the
// product's own limits come from src/config/rules.ts.
const ANSWER_MIN = 120;
const ANSWER_MAX = 220;
const TOO_LONG_MIN = 320;
const TOO_LONG_MAX = 390;
const MORE_MAX = 240;
const GENERIC_PER_CARD = 2;
const PASTED_PER_CARD = 1;
const TOO_LONG_PER_CARD = 1;
const CHAT_LINES_EACH = 5;
/** The one answerer who is vague on most cards. Nobody else may be. */
const BLAND_ANSWERER = "aditya";

const CARD_IDS = QUESTION_CARDS.map((card) => card.id);
const ANSWERER_KEYS = NAMED_ANSWERERS.map((persona) => persona.key);
const ALL_PERSONAS: Persona[] = [...EVALUATORS, ...NAMED_ANSWERERS, ...NAMED_ASKERS];
const INTRODUCING_ASKERS = NAMED_ASKERS.filter((asker) => asker.script.whenAnswerIsConsidered === "introduce");
const PASSING_ASKERS = NAMED_ASKERS.filter((asker) => asker.script.whenAnswerIsConsidered === "pass");

function sorted(values: readonly string[]): string[] {
  return [...values].sort();
}

/** Every piece of writing in the demo content, with a label saying where it is. */
function everyText(): { where: string; text: string }[] {
  const all: { where: string; text: string }[] = [];

  for (const persona of ALL_PERSONAS) {
    const fields: Record<string, string> = {
      firstName: persona.firstName,
      roleTitle: persona.roleTitle,
      employer: persona.employer,
      college: persona.college,
      degree: persona.degree,
      aboutWeekend: persona.aboutWeekend,
      aboutSurprise: persona.aboutSurprise,
      aboutLookingFor: persona.aboutLookingFor,
    };
    for (const [field, text] of Object.entries(fields)) all.push({ where: `${persona.key}.${field}`, text });
  }
  for (const evaluator of EVALUATORS) all.push({ where: `${evaluator.key}.shows`, text: evaluator.shows });
  for (const asker of NAMED_ASKERS) all.push({ where: `${asker.key}.openingLine`, text: asker.script.openingLine });

  for (const [cardId, answers] of Object.entries(ANSWER_BANK)) {
    for (const [key, answer] of Object.entries(answers)) {
      all.push({ where: `${cardId}/${key}.text`, text: answer.text });
      all.push({ where: `${cardId}/${key}.more`, text: answer.more });
    }
  }
  for (const [key, answer] of Object.entries(STOCK_ANSWERS)) {
    all.push({ where: `stock/${key}.text`, text: answer.text });
    all.push({ where: `stock/${key}.more`, text: answer.more });
  }
  for (const [chat, lists] of Object.entries({ answererChat: ANSWERER_CHAT, askerChat: ASKER_CHAT })) {
    for (const [key, lines] of Object.entries(lists)) {
      lines.forEach((text, index) => all.push({ where: `${chat}/${key}[${index}]`, text }));
    }
  }
  CONSIDERED_ANSWER_HINTS.stockPhrases.forEach((text, index) => all.push({ where: `stockPhrases[${index}]`, text }));

  return all;
}

describe("personas", () => {
  it("gives every persona a unique key that is their first name in lower case", () => {
    const keys = ALL_PERSONAS.map((persona) => persona.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const persona of ALL_PERSONAS) {
      expect(persona.key).toMatch(/^[a-z]+$/);
      expect(persona.key).toBe(persona.firstName.toLowerCase());
    }
  });

  it("gives every persona a unique seven-digit candidate id", () => {
    const ids = ALL_PERSONAS.map((persona) => persona.candidateId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^\d{7}$/);
  });

  it("uses only home states, languages and intents the app knows, and everyone speaks English", () => {
    const problems: string[] = [];
    for (const persona of ALL_PERSONAS) {
      if (!(HOME_STATES as readonly string[]).includes(persona.homeState)) {
        problems.push(`${persona.key}: home state ${persona.homeState}`);
      }
      for (const language of persona.languages) {
        if (!(LANGUAGES as readonly string[]).includes(language)) problems.push(`${persona.key}: language ${language}`);
      }
      if (!persona.languages.includes("English")) problems.push(`${persona.key}: no English`);
      if (new Set(persona.languages).size !== persona.languages.length) problems.push(`${persona.key}: repeated language`);
      if (!(INTENTS as readonly string[]).includes(persona.intent)) problems.push(`${persona.key}: intent ${persona.intent}`);
    }
    expect(problems).toEqual([]);
  });

  it("keeps every about line present and within the profile limit", () => {
    const problems: string[] = [];
    for (const persona of ALL_PERSONAS) {
      for (const field of ["aboutWeekend", "aboutSurprise", "aboutLookingFor"] as const) {
        const length = persona[field].length;
        if (length === 0 || length > ABOUT_MAX_CHARS) problems.push(`${persona.key}.${field}: ${length} characters`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("fills in the work and study details of every persona", () => {
    for (const persona of ALL_PERSONAS) {
      for (const field of ["roleTitle", "employer", "college", "degree"] as const) {
        expect(persona[field].trim().length, `${persona.key}.${field}`).toBeGreaterThan(0);
      }
      // Most people finish an engineering degree at 21 to 23.
      expect(persona.gradYear - persona.birthYear, `${persona.key} graduated at a believable age`).toBeGreaterThanOrEqual(21);
      expect(persona.gradYear - persona.birthYear).toBeLessThanOrEqual(23);
    }
  });
});

describe("the evaluators", () => {
  it("are the five the sign-in screen offers, each as described", () => {
    const summary = EVALUATORS.map((p) => [p.key, p.gender, p.seeking, p.birthYear, p.homeState]);
    expect(summary).toEqual([
      ["ananya", "woman", "men", 2001, "Uttar Pradesh"],
      ["meera", "woman", "men", 1999, "Kerala"],
      ["rohit", "man", "women", 2000, "Odisha"],
      ["imran", "man", "women", 1999, "Madhya Pradesh"],
      ["vikram", "man", "women", 1998, "Rajasthan"],
    ]);
  });

  it("each say on the sign-in screen what they let you see", () => {
    for (const evaluator of EVALUATORS) expect(evaluator.shows.trim().length, evaluator.key).toBeGreaterThan(0);
  });
});

describe("the named answerers", () => {
  it("are twelve men seeking women, born 1995 to 2001", () => {
    expect(NAMED_ANSWERERS).toHaveLength(12);
    for (const persona of NAMED_ANSWERERS) {
      expect(persona.gender, persona.key).toBe("man");
      expect(persona.seeking, persona.key).toBe("women");
      expect(persona.birthYear, persona.key).toBeGreaterThanOrEqual(1995);
      expect(persona.birthYear, persona.key).toBeLessThanOrEqual(2001);
    }
  });
});

describe("the named askers", () => {
  it("are eight women seeking men, born 1998 to 2003", () => {
    expect(NAMED_ASKERS).toHaveLength(8);
    for (const persona of NAMED_ASKERS) {
      expect(persona.gender, persona.key).toBe("woman");
      expect(persona.seeking, persona.key).toBe("men");
      expect(persona.birthYear, persona.key).toBeGreaterThanOrEqual(1998);
      expect(persona.birthYear, persona.key).toBeLessThanOrEqual(2003);
    }
  });

  it("each ask a different card from the library", () => {
    const asked = NAMED_ASKERS.map((asker) => asker.question.cardId);
    expect(new Set(asked).size).toBe(asked.length);
    for (const cardId of asked) expect(CARD_IDS).toContain(cardId);
  });

  it("has five who introduce themselves and three who pass", () => {
    expect(INTRODUCING_ASKERS).toHaveLength(5);
    expect(PASSING_ASKERS).toHaveLength(3);
  });

  it("gives every asker who introduces herself an opening line that fits", () => {
    for (const asker of INTRODUCING_ASKERS) {
      const length = asker.script.openingLine.trim().length;
      expect(length, asker.key).toBeGreaterThan(0);
      expect(length, asker.key).toBeLessThanOrEqual(OPENING_LINE_MAX_CHARS);
    }
  });

  it("has exactly one who introduces herself and then goes silent, and she is Tanvi", () => {
    const silent = NAMED_ASKERS.filter((asker) => asker.script.goesSilent);
    expect(silent.map((asker) => asker.key)).toEqual(["tanvi"]);
    expect(silent[0].script.whenAnswerIsConsidered).toBe("introduce");
  });

  it("includes Sneha, who introduces herself and replies", () => {
    const sneha = NAMED_ASKERS.find((asker) => asker.key === "sneha");
    expect(sneha?.script.whenAnswerIsConsidered).toBe("introduce");
    expect(sneha?.script.goesSilent).toBe(false);
  });
});

describe("the answer bank", () => {
  it("covers every card in the library and no others", () => {
    expect(sorted(Object.keys(ANSWER_BANK))).toEqual(sorted(CARD_IDS));
  });

  it("has an answer from all twelve named answerers on every card", () => {
    for (const cardId of CARD_IDS) {
      expect(sorted(Object.keys(ANSWER_BANK[cardId])), cardId).toEqual(sorted(ANSWERER_KEYS));
    }
  });

  it("keeps each answer to its length: short ones short, and the too-long one long but allowed", () => {
    const problems: string[] = [];
    for (const [cardId, answers] of Object.entries(ANSWER_BANK)) {
      for (const [key, answer] of Object.entries(answers)) {
        const length = answer.text.length;
        const [min, max] = answer.quality === "too_long" ? [TOO_LONG_MIN, TOO_LONG_MAX] : [ANSWER_MIN, ANSWER_MAX];
        if (length < min || length > max) {
          problems.push(`${cardId}/${key} (${answer.quality}): ${length} characters, wanted ${min} to ${max}`);
        }
        if (length > ANSWER_MAX_CHARS) problems.push(`${cardId}/${key}: over the product's limit`);
        if (!checkAnswerText(answer.text).ok) problems.push(`${cardId}/${key}: the app would refuse this answer`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("has on every card exactly two generic answers, one of them pasted, and one that is too long", () => {
    const problems: string[] = [];
    for (const [cardId, answers] of Object.entries(ANSWER_BANK)) {
      const list = Object.values(answers);
      const generic = list.filter((answer) => answer.quality === "generic").length;
      const tooLong = list.filter((answer) => answer.quality === "too_long").length;
      const pasted = list.filter((answer) => answer.pasted === true).length;
      const pastedButNotGeneric = list.filter((answer) => answer.pasted === true && answer.quality !== "generic").length;
      if (generic !== GENERIC_PER_CARD) problems.push(`${cardId}: ${generic} generic`);
      if (tooLong !== TOO_LONG_PER_CARD) problems.push(`${cardId}: ${tooLong} too long`);
      if (pasted !== PASTED_PER_CARD) problems.push(`${cardId}: ${pasted} pasted`);
      if (pastedButNotGeneric > 0) problems.push(`${cardId}: a pasted answer that is not generic`);
    }
    expect(problems).toEqual([]);
  });

  it("has at least one funny answer on every card, and the rest are specific or thoughtful", () => {
    for (const [cardId, answers] of Object.entries(ANSWER_BANK)) {
      const qualities = Object.values(answers).map((answer) => answer.quality);
      expect(qualities.filter((quality) => quality === "funny").length, cardId).toBeGreaterThanOrEqual(1);
      for (const quality of qualities) {
        expect(["specific", "funny", "thoughtful", "generic", "too_long"], cardId).toContain(quality);
      }
    }
  });

  it("makes only the bland persona generic on most cards, and nobody else more than twice", () => {
    const genericCount: Record<string, number> = {};
    for (const answers of Object.values(ANSWER_BANK)) {
      for (const [key, answer] of Object.entries(answers)) {
        if (answer.quality === "generic") genericCount[key] = (genericCount[key] ?? 0) + 1;
      }
    }
    expect(genericCount[BLAND_ANSWERER]).toBeGreaterThan(CARD_IDS.length / 2);
    for (const key of ANSWERER_KEYS) {
      if (key !== BLAND_ANSWERER) expect(genericCount[key] ?? 0, key).toBeLessThanOrEqual(2);
    }
  });

  it("keeps the stock phrases out of every answer that is meant to be good", () => {
    const problems: string[] = [];
    for (const [cardId, answers] of Object.entries(ANSWER_BANK)) {
      for (const [key, answer] of Object.entries(answers)) {
        if (answer.quality === "generic") continue;
        const lower = answer.text.toLowerCase();
        for (const phrase of CONSIDERED_ANSWER_HINTS.stockPhrases) {
          if (lower.includes(phrase)) problems.push(`${cardId}/${key}: "${phrase}"`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("gives every answer a short continuation for a follow-up", () => {
    const problems: string[] = [];
    for (const [cardId, answers] of Object.entries(ANSWER_BANK)) {
      for (const [key, answer] of Object.entries(answers)) {
        const length = answer.more.length;
        if (length === 0 || length > MORE_MAX) problems.push(`${cardId}/${key}.more: ${length} characters`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("never repeats an answer", () => {
    const texts = Object.values(ANSWER_BANK).flatMap((answers) => Object.values(answers).map((answer) => answer.text));
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe("stock answers for a question in her own words", () => {
  it("has one for each named answerer, of ordinary length, with a continuation", () => {
    expect(sorted(Object.keys(STOCK_ANSWERS))).toEqual(sorted(ANSWERER_KEYS));
    const problems: string[] = [];
    for (const [key, answer] of Object.entries(STOCK_ANSWERS)) {
      const length = answer.text.length;
      if (length < ANSWER_MIN || length > ANSWER_MAX) problems.push(`${key}: ${length} characters`);
      if (!checkAnswerText(answer.text).ok) problems.push(`${key}: the app would refuse this answer`);
      if (answer.more.length === 0 || answer.more.length > MORE_MAX) problems.push(`${key}.more: ${answer.more.length}`);
    }
    expect(problems).toEqual([]);
  });
});

describe("card keywords", () => {
  it("lists six to ten lower-case words for every card", () => {
    expect(sorted(Object.keys(CARD_KEYWORDS))).toEqual(sorted(CARD_IDS));
    for (const [cardId, words] of Object.entries(CARD_KEYWORDS)) {
      expect(words.length, cardId).toBeGreaterThanOrEqual(6);
      expect(words.length, cardId).toBeLessThanOrEqual(10);
      for (const word of words) expect(word, cardId).toMatch(/^[a-z]+$/);
    }
  });

  it("never points one word at two cards", () => {
    const words = Object.values(CARD_KEYWORDS).flat();
    expect(new Set(words).size).toBe(words.length);
  });
});

describe("chat lines", () => {
  it("gives every named answerer five messages that fit in a chat message", () => {
    expect(sorted(Object.keys(ANSWERER_CHAT))).toEqual(sorted(ANSWERER_KEYS));
    for (const [key, lines] of Object.entries(ANSWERER_CHAT)) {
      expect(lines, key).toHaveLength(CHAT_LINES_EACH);
      for (const line of lines) {
        expect(line.trim().length, key).toBeGreaterThan(0);
        expect(line.length, key).toBeLessThanOrEqual(MESSAGE_MAX_CHARS);
      }
    }
  });

  it("has every answerer open with thanks and suggest coffee in a public place by the end", () => {
    for (const [key, lines] of Object.entries(ANSWERER_CHAT)) {
      expect(lines[0].toLowerCase(), key).toContain("thank");
      const closing = `${lines[3]} ${lines[4]}`.toLowerCase();
      expect(closing, key).toContain("coffee");
      expect(closing, key).toContain("public");
    }
  });

  it("gives every asker who introduces herself five messages, and nobody else any", () => {
    expect(sorted(Object.keys(ASKER_CHAT))).toEqual(sorted(INTRODUCING_ASKERS.map((asker) => asker.key)));
    for (const asker of INTRODUCING_ASKERS) {
      if (asker.script.goesSilent) continue;
      const lines = ASKER_CHAT[asker.key];
      expect(lines, asker.key).toHaveLength(CHAT_LINES_EACH);
      for (const line of lines) {
        expect(line.trim().length, asker.key).toBeGreaterThan(0);
        expect(line.length, asker.key).toBeLessThanOrEqual(MESSAGE_MAX_CHARS);
      }
    }
  });

  it("leaves the asker who goes silent with nothing to say", () => {
    expect(ASKER_CHAT.tanvi).toEqual([]);
  });

  it("lists about twenty stock phrases, lower case and without repeats", () => {
    const phrases = CONSIDERED_ANSWER_HINTS.stockPhrases;
    expect(phrases.length).toBeGreaterThanOrEqual(18);
    expect(phrases.length).toBeLessThanOrEqual(26);
    expect(new Set(phrases).size).toBe(phrases.length);
    for (const phrase of phrases) expect(phrase).toBe(phrase.toLowerCase().trim());
  });
});

describe("everything a member could read", () => {
  it("contains no phone number, email address, payment id or link", () => {
    const problems = everyText()
      .filter(({ text }) => findContactDetails(text).length > 0)
      .map(({ where, text }) => `${where}: ${findContactDetails(text).join(", ")}`);
    expect(problems).toEqual([]);
  });

  it("contains no emoji", () => {
    const problems = everyText()
      .filter(({ text }) => /\p{Extended_Pictographic}/u.test(text))
      .map(({ where }) => where);
    expect(problems).toEqual([]);
  });

  it("never mentions caste, religion or salary", () => {
    const banned = /\b(castes?|religions?|religious|salary|salaries)\b/i;
    const problems = everyText()
      .filter(({ text }) => banned.test(text))
      .map(({ where }) => where);
    expect(problems).toEqual([]);
  });

  it("uses no long dashes or curly quotes, which the rest of the app avoids", () => {
    const problems = everyText()
      .filter(({ text }) => /[–—‘’“”]/.test(text))
      .map(({ where }) => where);
    expect(problems).toEqual([]);
  });
});
