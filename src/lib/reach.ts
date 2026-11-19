/**
 * How many people one invitation email would actually bring in.
 *
 * "A million registered candidates" is a list, not an audience: the
 * addresses are three to six years old and email is the only channel the
 * company's own terms allow for promotion. This funnel turns the list into
 * an honest estimate, stage by stage, so the plan starts from hundreds of
 * people in one city and not from a million.
 *
 * Every rate is an assumption that can be changed on the page that shows
 * this. The defaults say where each one comes from.
 */

export type ReachInputs = {
  /** Addresses the invitation is sent to. */
  addresses: number;
  /** Share of those addresses that still work. */
  stillValid: number;
  /** Share of delivered emails that are clicked. */
  clicked: number;
  /** Share of people who click who go on to create an account. */
  joined: number;
  /** Share of new accounts that finish joining (verify, consent, write a profile). */
  finished: number;
  /** Share of those who live in the launch city. */
  inCity: number;
  /** Share of those who are on the asking side of the city's pool. */
  askers: number;
};

export type ReachResult = {
  delivered: number;
  clicked: number;
  joined: number;
  finished: number;
  inCity: number;
  askers: number;
  answerers: number;
  /** Null when there would be no askers at all. */
  answerersPerAsker: number | null;
};

export function reachFunnel(inputs: ReachInputs): ReachResult {
  const delivered = inputs.addresses * inputs.stillValid;
  const clicked = delivered * inputs.clicked;
  const joined = clicked * inputs.joined;
  const finished = joined * inputs.finished;
  const inCity = finished * inputs.inCity;
  const askers = inCity * inputs.askers;
  const answerers = inCity - askers;
  return {
    delivered: Math.round(delivered),
    clicked: Math.round(clicked),
    joined: Math.round(joined),
    finished: Math.round(finished),
    inCity: Math.round(inCity),
    askers: Math.round(askers),
    answerers: Math.round(answerers),
    answerersPerAsker: askers > 0 ? Math.round((answerers / askers) * 10) / 10 : null,
  };
}

/** Where each default comes from. Shown beside the calculator. */
export const REACH_DEFAULTS: { value: ReachInputs; basis: Record<keyof ReachInputs, string> } = {
  value: {
    addresses: 1_000_000,
    stillValid: 0.65,
    clicked: 0.0196,
    joined: 0.265,
    finished: 0.7,
    inCity: 0.45,
    askers: 0.2,
  },
  basis: {
    addresses: "The brief: over a million candidates from the 2020 to 2023 batches.",
    stillValid: "Assumption. Addresses are three to six years old; no published figure exists for a list this dormant.",
    clicked:
      "A published benchmark for emails to lapsed customers (1.96% click). It describes shopping lists, not a hiring list pitched something unrelated, so treat it as a ceiling.",
    joined:
      "Derived from the same benchmark (0.52% of emails convert, which is about a quarter of clicks). An assumption for this product.",
    finished: "Assumption. Joining takes a few minutes and includes verification and a declaration.",
    inCity:
      "Assumption. Most of the company's job listings name Bengaluru, but where candidates live today is not known.",
    askers:
      "Estimate. Engineering graduates are about 71% men, and women marry about four years earlier, so the single pool is roughly four men to one woman.",
  },
};
