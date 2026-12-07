/**
 * Draws the app's icons: the product's red tick on the paper colour.
 *
 *   public/icon-192.png, public/icon-512.png   the web app manifest's icons
 *   src/app/apple-icon.png                     what an iPhone keeps on its home screen
 *   src/app/favicon.ico                        the browser tab's icon, at 16, 32 and 48 pixels
 *
 * Next.js finds the last two by their names and links them from every page.
 *
 * It needs nothing but Node itself. The tick is drawn pixel by pixel and the
 * pixels are written out by the small PNG encoder at the bottom, which uses
 * Node's built-in zlib for compression; the favicon is those PNGs in an .ico
 * wrapper. Run it again after changing a colour or the tick:
 *
 *   node scripts/make-icons.mjs
 */

import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

/** --color-paper and --color-mark in src/app/globals.css. */
const PAPER = [0xfc, 0xfd, 0xfe];
const MARK = [0xc9, 0x36, 0x2c];

/** The tick in src/components/shell/Wordmark.tsx, in its 20-unit drawing space, with the same pen width. */
const TICK = [
  [3.5, 10.5],
  [8, 15],
  [16.5, 4.5],
];
const PEN_WIDTH = 2.6;

/**
 * How much of the icon's width the tick spans. A phone may crop an icon to a
 * circle whose radius is 40% of its width; at this size every point of the
 * tick stays inside that circle, so one drawing serves both kinds of icon.
 * An iPhone rounds the corners but crops nothing, so the same size suits it.
 */
const SPAN = 0.56;

/** A browser tab shows the icon whole and very small, so there the tick fills more of it. */
const TAB_SPAN = 0.8;

/** Every picture to write: where it goes, how big it is and how much of it the tick spans. */
const PICTURES = [
  { file: "public/icon-192.png", size: 192, span: SPAN },
  { file: "public/icon-512.png", size: 512, span: SPAN },
  // 180 by 180 is the size an iPhone asks for. It must have no transparent parts, and it has none.
  { file: "src/app/apple-icon.png", size: 180, span: SPAN },
];

/** The favicon holds one picture per size, so that each screen density picks a sharp one. */
const FAVICON = { file: "src/app/favicon.ico", sizes: [16, 32, 48], span: TAB_SPAN };

// ------------------------------------------------------------------ drawing

/** The distance from point p to the line segment from a to b. */
function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * The icon as rows of pixel bytes: RGB, or RGBA when `channels` is 4 (the
 * favicon's pictures, which an .ico file expects with an alpha channel; the
 * icon is opaque all the same). A pixel is red where the pen covers it, paper
 * elsewhere, and a blend of the two along the edge (how far the edge cuts into
 * the pixel decides the blend), so the tick has smooth sides and round ends
 * like a felt pen's.
 */
function drawIcon(size, span, channels = 3) {
  const xs = TICK.map((point) => point[0]);
  const ys = TICK.map((point) => point[1]);
  const width = Math.max(...xs) - Math.min(...xs) + PEN_WIDTH;
  const centreX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const centreY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const scale = (span * size) / width;
  const points = TICK.map(([x, y]) => [size / 2 + (x - centreX) * scale, size / 2 + (y - centreY) * scale]);
  const radius = (PEN_WIDTH / 2) * scale;

  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(size * channels);
    for (let x = 0; x < size; x += 1) {
      const centre = [x + 0.5, y + 0.5];
      let distance = Infinity;
      for (let index = 1; index < points.length; index += 1) {
        distance = Math.min(distance, distanceToSegment(centre, points[index - 1], points[index]));
      }
      const ink = Math.min(1, Math.max(0, radius - distance + 0.5));
      for (let channel = 0; channel < 3; channel += 1) {
        row[x * channels + channel] = Math.round(PAPER[channel] * (1 - ink) + MARK[channel] * ink);
      }
      if (channels === 4) row[x * channels + 3] = 0xff;
    }
    rows.push(row);
  }
  return rows;
}

// -------------------------------------------------------------- PNG writing

const CRC_TABLE = Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

/** The CRC-32 checksum every PNG chunk ends with. */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** One PNG chunk: its length, its four-letter type, its data and a checksum of the type and data. */
function chunk(type, data) {
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
}

/** A complete PNG file: 8 bits a channel, RGB or RGBA, every row stored unfiltered and then compressed. */
function encodePng(rows, channels = 3) {
  const height = rows.length;
  const width = rows[0].length / channels;

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = channels === 4 ? 6 : 2; // colour type: RGBA or RGB
  header[10] = 0; // compression: deflate
  header[11] = 0; // filtering: the standard set
  header[12] = 0; // no interlacing

  // Each row starts with the number of its filter; 0 means none.
  const raw = Buffer.concat(rows.flatMap((row) => [Buffer.from([0]), row]));

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// -------------------------------------------------------------- ICO writing

/**
 * An .ico file holding one PNG per size, which every current browser reads:
 * a six-byte header, a sixteen-byte entry for each picture saying its size and
 * where its bytes start, then the pictures themselves.
 */
function encodeIco(pictures) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 means an icon (2 would be a cursor)
  header.writeUInt16LE(pictures.length, 4);

  let offset = header.length + 16 * pictures.length;
  const entries = pictures.map(({ size, png }) => {
    const entry = Buffer.alloc(16);
    entry[0] = size % 256; // width in pixels; 0 stands for 256
    entry[1] = size % 256; // height in pixels
    entry[2] = 0; // no palette
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // one colour plane
    entry.writeUInt16LE(32, 6); // bits per pixel: RGBA
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });

  return Buffer.concat([header, ...entries, ...pictures.map(({ png }) => png)]);
}

// ------------------------------------------------------------------ writing

function write(file, bytes) {
  writeFileSync(new URL(`../${file}`, import.meta.url), bytes);
  console.log(`Wrote ${file}`);
}

for (const { file, size, span } of PICTURES) {
  write(file, encodePng(drawIcon(size, span)));
}

write(
  FAVICON.file,
  encodeIco(FAVICON.sizes.map((size) => ({ size, png: encodePng(drawIcon(size, FAVICON.span, 4), 4) }))),
);
