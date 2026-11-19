import { describe, expect, it } from "vitest";

import { monogramAvatar } from "./avatar";

/**
 * A small check that a string is a well-formed SVG document: every tag that
 * opens is closed in the right order, and no stray "<" or "&" sits in the text.
 */
function isWellFormed(svg: string): boolean {
  const open: string[] = [];
  const tags = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z][a-zA-Z0-9-]*="[^"<>]*")*)\s*(\/?)>/g;
  let position = 0;
  for (const tag of svg.matchAll(tags)) {
    const textBefore = svg.slice(position, tag.index);
    if (/[<>]/.test(textBefore) || /&(?!(?:amp|lt|gt|quot|apos);)/.test(textBefore)) return false;
    position = tag.index + tag[0].length;

    const [, closing, name, , selfClosing] = tag;
    if (closing) {
      if (open.pop() !== name) return false;
    } else if (!selfClosing) {
      open.push(name);
    }
  }
  return open.length === 0 && position === svg.length;
}

describe("the monogram avatar", () => {
  it("is a complete SVG document on a 96 by 96 canvas", () => {
    const svg = monogramAvatar("Ananya", "f-001");
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"')).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(isWellFormed(svg)).toBe(true);
  });

  it("shows the first letter of the name, in capitals, in a serif face", () => {
    const svg = monogramAvatar("rohit", "m-001");
    expect(svg).toContain(">R</text>");
    expect(svg).toContain(`font-family="Georgia, 'Times New Roman', serif"`);
  });

  it("ignores spaces before the name", () => {
    expect(monogramAvatar("  meera", "x")).toContain(">M</text>");
  });

  it("gives the same picture every time for the same name and seed", () => {
    expect(monogramAvatar("Imran", "m-014")).toBe(monogramAvatar("Imran", "m-014"));
  });

  it("gives visibly different pictures to different seeds", () => {
    const pictures = new Set(Array.from({ length: 40 }, (_, index) => monogramAvatar("Asha", `member-${index}`)));
    expect(pictures.size).toBeGreaterThan(15);

    const backgrounds = new Set(
      Array.from({ length: 40 }, (_, index) => /<rect[^>]*fill="(#[0-9A-F]{6})"/.exec(monogramAvatar("Asha", `member-${index}`))?.[1]),
    );
    expect(backgrounds.size).toBeGreaterThan(5);
  });

  it("uses a question mark when the name gives no letter", () => {
    for (const name of ["", " ", "\n\t", "\u0000abc"]) {
      const svg = monogramAvatar(name, "seed");
      expect(svg).toContain(">?</text>");
      expect(isWellFormed(svg)).toBe(true);
    }
  });

  it("never lets a name act as markup", () => {
    const svg = monogramAvatar("<script>alert(1)</script>", "seed");
    expect(svg).not.toContain("<script");
    expect(svg).toContain(">&lt;</text>");
    expect(isWellFormed(svg)).toBe(true);

    expect(monogramAvatar("&co", "seed")).toContain(">&amp;</text>");
    expect(monogramAvatar('"quoted"', "seed")).toContain(">&quot;</text>");
    expect(isWellFormed(monogramAvatar("'", "seed"))).toBe(true);
  });

  it("keeps a letter from an Indian script whole", () => {
    const devanagari = monogramAvatar("अनन्या", "seed");
    expect(devanagari).toContain(">अ</text>");
    expect(isWellFormed(devanagari)).toBe(true);

    const tamil = monogramAvatar("கார்த்திக்", "seed");
    expect(tamil).toContain(">க</text>");
    expect(isWellFormed(tamil)).toBe(true);
  });

  it("does not cut an emoji in half", () => {
    const svg = monogramAvatar("😀 Smiley", "seed");
    expect(svg).toContain(">😀</text>");
  });

  it("fetches nothing from outside and carries no script or raster image", () => {
    for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      const svg = monogramAvatar("Vikram", seed);
      expect(svg).not.toMatch(/<script|<image|<foreignObject|href=|url\(|data:/i);
      // The only address in the document is the SVG namespace itself.
      expect(svg.match(/https?:\/\//g)).toEqual(["http://"]);
    }
  });

  it("stays well under two kilobytes", () => {
    for (const [name, seed] of [
      ["Ananya", "f-001"],
      ["<script>", "seed"],
      ["கார்த்திக்", "another-seed"],
      ["", ""],
    ]) {
      expect(new TextEncoder().encode(monogramAvatar(name, seed)).length).toBeLessThan(1000);
    }
  });
});
