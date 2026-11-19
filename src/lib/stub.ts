import type { Gender } from "@/config/options";

import { ageBand } from "./age";

const GENDER_WORDS: Record<Gender, string> = {
  woman: "A woman",
  man: "A man",
  nonbinary: "A non-binary person",
};

/** "Hindi", "Hindi and English", "Hindi, Kannada and English". */
export function listInWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The stub: everything an answerer is told about whoever asked a question.
 * No name, no photo, no employer, no college, and an age band instead of an
 * age. Languages appear only if the asker chose to show them.
 *
 * describeAsker({ gender: "woman", age: 25, cityName: "Bengaluru", languages: ["Hindi", "English"] })
 *   -> "A woman, 24-27, in Bengaluru. Speaks Hindi and English."
 */
export function describeAsker(asker: {
  gender: Gender;
  age: number;
  cityName: string;
  /** Pass only when the asker ticked "show my languages". */
  languages?: readonly string[];
}): string {
  const who = `${GENDER_WORDS[asker.gender]}, ${ageBand(asker.age)}, in ${asker.cityName}.`;
  if (!asker.languages || asker.languages.length === 0) return who;
  return `${who} Speaks ${listInWords(asker.languages)}.`;
}
