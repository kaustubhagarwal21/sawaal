import { stableHash } from "./fair-draw";

/**
 * The picture used for demo personas and for members who have not added a photo.
 *
 * This product is about words, so the picture is made of type: the first
 * letter of the name in a serif face on a quiet, paper-like background. It is
 * a complete SVG document with nothing fetched from outside and no script, so
 * it can be stored as text and served through the same guarded route as a
 * real photo.
 *
 * Everything that varies (the tone, the small detail and where it sits) comes
 * from a hash of the seed, so one person always gets the same picture and two
 * people rarely get the same one.
 */

type Tone = {
  /** The background. */
  paper: string;
  /** A darker shade of the same colour, used for the letter and the detail. */
  ink: string;
};

/** Ten muted paper-and-ink pairs. Each ink is dark enough to read on its paper. */
const TONES: readonly Tone[] = [
  { paper: "#E7E0D5", ink: "#5C5346" }, // warm stone
  { paper: "#E6CFC2", ink: "#8A4B34" }, // clay
  { paper: "#D6DDCF", ink: "#47583F" }, // sage
  { paper: "#CFD8E3", ink: "#3B4E68" }, // dusk blue
  { paper: "#E0D2DC", ink: "#62405A" }, // plum
  { paper: "#EBDDB8", ink: "#7A5A1E" }, // ochre
  { paper: "#DADBC0", ink: "#55592C" }, // moss
  { paper: "#EAD6D3", ink: "#824650" }, // rose ash
  { paper: "#D5DADB", ink: "#414F54" }, // slate
  { paper: "#CDDEDB", ink: "#2F5753" }, // deep teal
];

const SIZE = 96;

/**
 * Where the detail may sit. The four spots are near the corners but far
 * enough in that they survive when the interface crops the picture to a
 * circle, and far enough out that they never touch the letter.
 */
const SPOTS = [
  { x: 24, y: 24 },
  { x: 72, y: 24 },
  { x: 24, y: 72 },
  { x: 72, y: 72 },
] as const;

/** Shown when the name gives us no usable letter. A question mark suits a product named after questions. */
const FALLBACK_LETTER = "?";

/**
 * The first character of the name, in upper case where the script has one.
 * Reading by code point keeps a Devanagari or Tamil letter whole and does not
 * cut an emoji in half.
 */
function firstLetter(name: string): string {
  const first = Array.from(name.trim())[0];
  if (first === undefined) return FALLBACK_LETTER;
  const code = first.codePointAt(0) ?? 0;
  // Control characters and broken halves of characters are not allowed inside an SVG document.
  const isControl = code < 0x20 || (code >= 0x7f && code <= 0x9f);
  const isBrokenHalf = code >= 0xd800 && code <= 0xdfff;
  if (isControl || isBrokenHalf) return FALLBACK_LETTER;
  return first.toUpperCase();
}

/** A name is typed by a member, so its letter must never be able to act as markup. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** One quiet mark: an arc across a corner, a dot, or a short rule. */
function detail(kind: number, spot: { x: number; y: number }, ink: string): string {
  if (kind === 0) {
    // A circle centred on the nearest corner of the picture; only a quarter of it is inside the frame.
    const cornerX = spot.x < SIZE / 2 ? 0 : SIZE;
    const cornerY = spot.y < SIZE / 2 ? 0 : SIZE;
    return `<circle cx="${cornerX}" cy="${cornerY}" r="30" fill="none" stroke="${ink}" stroke-width="1.5" opacity="0.4"/>`;
  }
  if (kind === 1) {
    return `<circle cx="${spot.x}" cy="${spot.y}" r="3.5" fill="${ink}" opacity="0.45"/>`;
  }
  return `<line x1="${spot.x - 9}" y1="${spot.y}" x2="${spot.x + 9}" y2="${spot.y}" stroke="${ink}" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>`;
}

/**
 * A typographic avatar as a self-contained SVG document.
 * The same name and seed always give exactly the same text.
 */
export function monogramAvatar(name: string, seed: string): string {
  // Three separate hashes, so that the tone, the kind of detail and its place vary independently.
  const tone = TONES[stableHash(`${seed}:tone`) % TONES.length];
  const kind = stableHash(`${seed}:detail`) % 3;
  const spot = SPOTS[stableHash(`${seed}:spot`) % SPOTS.length];
  const letter = escapeXml(firstLetter(name));

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}" role="img">`,
    `<rect width="${SIZE}" height="${SIZE}" fill="${tone.paper}"/>`,
    detail(kind, spot, tone.ink),
    `<text x="48" y="49" text-anchor="middle" dominant-baseline="central" font-family="Georgia, 'Times New Roman', serif" font-size="44" fill="${tone.ink}">${letter}</text>`,
    `</svg>`,
  ].join("");
}
