/**
 * What two of the joining actions send back to their forms. Most actions
 * send a FormState (one sentence to show); these also carry a record to show.
 * Null before the form has been sent.
 */

/** DEMO ONLY: the stand-in eLitmus record made for this account. */
export type DemoRecordState =
  | null
  | { ok: false; message: string }
  | { ok: true; candidateId: string; email: string };

/** An eLitmus record found from a candidate id and its registered email. */
export type FoundRecord = {
  candidateId: string;
  email: string;
  fullName: string;
  degree: string;
  college: string;
  gradYear: number;
  /** SIMULATED: the one-time code eLitmus would email, shown on the screen because no email is sent. */
  code: string;
};

export type LookUpState = null | { ok: false; message: string } | ({ ok: true } & FoundRecord);
