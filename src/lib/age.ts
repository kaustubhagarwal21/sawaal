import { AGE_BAND_YEARS, MIN_AGE } from "@/config/rules";

/**
 * We store only the year of birth, so an age is right to within a year.
 * That is deliberate: it is enough to show, and less to lose.
 */
export function ageFrom(birthYear: number, now: Date): number {
  return now.getUTCFullYear() - birthYear;
}

/**
 * The adult check has to be certain, so it assumes the latest possible
 * birthday: someone born in December of their birth year.
 */
export function isCertainlyAdult(birthYear: number, now: Date): boolean {
  return ageFrom(birthYear, now) - 1 >= MIN_AGE;
}

/**
 * The band an answerer is shown instead of an exact age, for example "24-27".
 * Bands are anchored at 20 so that they do not shift from person to person.
 */
export function ageBand(age: number): string {
  if (age < 20) return `${MIN_AGE}-19`;
  const start = 20 + Math.floor((age - 20) / AGE_BAND_YEARS) * AGE_BAND_YEARS;
  return `${start}-${start + AGE_BAND_YEARS - 1}`;
}
