import { describe, expect, it } from "vitest";

import { looksLikeId } from "@/components/safety/ids";
import {
  introductionFromForm,
  targetFields,
  targetFromForm,
  type BlockReportTarget,
} from "@/components/safety/target";

const ID = "6f1c2a9e-4b7d-4c1a-9e2f-3d5b8a7c6e10";

function form(fields: Record<string, string | Blob>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

describe("what counts as an id", () => {
  it("accepts the ids the database makes, in either case", () => {
    expect(looksLikeId(ID)).toBe(true);
    expect(looksLikeId(ID.toUpperCase())).toBe(true);
  });

  it("refuses anything else before it reaches a query", () => {
    for (const value of [undefined, null, 42, "", "not-an-id", `${ID} `, `${ID}x`, `${ID}' or '1'='1`, ID.slice(1)]) {
      expect(looksLikeId(value)).toBe(false);
    }
  });
});

describe("the target of a block or a report", () => {
  it("travels through the form and back unchanged", () => {
    const targets: BlockReportTarget[] = [
      { kind: "member", memberId: ID },
      { kind: "answer", answerId: ID },
    ];
    for (const target of targets) {
      const { kind, id } = targetFields(target);
      expect(targetFromForm(form({ targetKind: kind, targetId: id }))).toEqual(target);
    }
  });

  it("names an answer, not a person, when the reader wrote the answer", () => {
    expect(targetFields({ kind: "answer", answerId: ID })).toEqual({ kind: "answer", id: ID });
  });

  it("is refused when the fields are missing or have been altered", () => {
    expect(targetFromForm(form({}))).toBeNull();
    expect(targetFromForm(form({ targetKind: "member" }))).toBeNull();
    expect(targetFromForm(form({ targetId: ID }))).toBeNull();
    expect(targetFromForm(form({ targetKind: "question", targetId: ID }))).toBeNull();
    expect(targetFromForm(form({ targetKind: "member", targetId: "someone" }))).toBeNull();
    expect(targetFromForm(form({ targetKind: "member", targetId: new Blob([ID]) }))).toBeNull();
  });
});

describe("the introduction a report from a conversation is about", () => {
  it("travels in its own hidden field and comes back as it went", () => {
    expect(introductionFromForm(form({ targetKind: "member", targetId: ID, introductionId: ID }))).toBe(ID);
  });

  it("is absent when the field is missing or has been altered", () => {
    expect(introductionFromForm(form({ targetKind: "member", targetId: ID }))).toBeNull();
    expect(introductionFromForm(form({ introductionId: "not-an-id" }))).toBeNull();
    expect(introductionFromForm(form({ introductionId: new Blob([ID]) }))).toBeNull();
  });
});
