/**
 * Draws the app's icons: the product's red tick on the paper colour, as
 * public/icon-192.png and public/icon-512.png for the web app manifest.
 *
 * It needs nothing but Node itself. The tick is drawn pixel by pixel and the
 * pixels are written out by the small PNG encoder at the bottom, which uses
 * Node's built-in zlib for compression. Run it again after changing a colour
 * or the tick:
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
 */
const SPAN = 0.56;

const SIZES = [192, 512];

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
 * The icon as rows of RGB bytes. A pixel is red where the pen covers it,
 * paper elsewhere, and a blend of the two along the edge (how far the edge
 * cuts into the pixel decides the blend), so the tick has smooth sides and
 * round ends like a felt pen's.
 */
function drawIcon(size) {
  const xs = TICK.map((point) => point[0]);
  const ys = TICK.map((point) => point[1]);
  const width = Math.max(...xs) - Math.min(...xs) + PEN_WIDTH;
  const centreX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const centreY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const scale = (SPAN * size) / width;
  const points = TICK.map(([x, y]) => [size / 2 + (x - centreX) * scale, size / 2 + (y - centreY) * scale]);
  const radius = (PEN_WIDTH / 2) * scale;

  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(size * 3);
    for (let x = 0; x < size; x += 1) {
      const centre = [x + 0.5, y + 0.5];
      let distance = Infinity;
      for (let index = 1; index < points.length; index += 1) {
        distance = Math.min(distance, distanceToSegment(centre, points[index - 1], points[index]));
      }
      const ink = Math.min(1, Math.max(0, radius - distance + 0.5));
      for (let channel = 0; channel < 3; channel += 1) {
        row[x * 3 + channel] = Math.round(PAPER[channel] * (1 - ink) + MARK[channel] * ink);
      }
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

/** A complete PNG file: 8-bit RGB, no transparency, every row stored unfiltered and then compressed. */
function encodePng(rows) {
  const height = rows.length;
  const width = rows[0].length / 3;

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // colour type: RGB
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

for (const size of SIZES) {
  const file = new URL(`../public/icon-${size}.png`, import.meta.url);
  writeFileSync(file, encodePng(drawIcon(size)));
  console.log(`Wrote public/icon-${size}.png`);
}
