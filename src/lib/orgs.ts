/**
 * Comparing the names of colleges and employers.
 *
 * "Never show me to people from my company" is only as good as the comparison
 * behind it. People type "TCS", "Tata Consultancy Services" and "TCS Ltd."
 * for the same employer, so names are reduced to a key before comparing, and
 * the commonest short forms among large IT employers are mapped by hand.
 * It will still miss unusual spellings; the privacy page says so.
 */

const SHORT_FORMS: Record<string, string> = {
  tcs: "tataconsultancyservices",
  infy: "infosys",
  hcl: "hcltech",
  hcltechnologies: "hcltech",
  techm: "techmahindra",
  cts: "cognizant",
  cognizanttechnologysolutions: "cognizant",
  lti: "ltimindtree",
  lntinfotech: "ltimindtree",
  mindtree: "ltimindtree",
  accenturesolutions: "accenture",
  capgeminitechnologyservices: "capgemini",
  wiprotechnologies: "wipro",
  ibmindia: "ibm",
  deloitteconsulting: "deloitte",
};

/** Endings that carry no meaning ("Infosys Limited" is "Infosys"). */
const ENDINGS = /(privatelimited|pvtltd|limited|ltd|inc|llp|india)$/;

/** A comparison key for an organisation's name, or null when no name was given. */
export function orgKey(name: string | null | undefined): string | null {
  if (!name) return null;
  let key = name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
  // Strip endings repeatedly: "Infosys India Pvt Ltd" has three of them.
  while (ENDINGS.test(key) && key.replace(ENDINGS, "").length > 0) {
    key = key.replace(ENDINGS, "");
  }
  if (key.length === 0) return null;
  return SHORT_FORMS[key] ?? key;
}

/** True only when both names are present and reduce to the same key. */
export function sameOrg(a: string | null | undefined, b: string | null | undefined): boolean {
  const keyA = orgKey(a);
  return keyA !== null && keyA === orgKey(b);
}
