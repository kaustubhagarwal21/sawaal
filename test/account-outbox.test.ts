import { describe, expect, it } from "vitest";

import { insideLink, linkLabel, noticeRow, noticesSummary } from "@/app/(app)/outbox/outbox-view";
import type { Notice } from "@/server/inbox";

// 5:30 pm on Friday 20 November in India.
const NOW = new Date("2026-11-20T12:00:00Z");
const INTRODUCTION_ID = "0b9d8c7e-6f5a-4e3d-8c2b-1a0f9e8d7c6b";

function notice(input: Partial<Notice> = {}): Notice {
  return {
    id: 7,
    subject: "Your answer was read",
    body: "The person who asked has read your answer.",
    link: null,
    createdAt: NOW,
    readAt: null,
    ...input,
  };
}

describe("a notice's link", () => {
  it("is used when it is a path inside the app", () => {
    expect(insideLink(`/chat/${INTRODUCTION_ID}`)).toBe(`/chat/${INTRODUCTION_ID}`);
    expect(insideLink("/legal/rules")).toBe("/legal/rules");
    expect(insideLink(null)).toBeNull();
  });

  it("is dropped when it could lead anywhere else", () => {
    for (const link of ["https://example.com", "//example.com/x", "/\\example.com", "javascript:alert(1)", " /home", "chat/1"]) {
      expect(insideLink(link)).toBeNull();
    }
  });

  it("says where it goes", () => {
    expect(linkLabel(`/chat/${INTRODUCTION_ID}`)).toBe("Go to the conversation");
    expect(linkLabel("/introductions")).toBe("Go to your introductions");
    expect(linkLabel("/question/abc")).toBe("Go to your question");
    expect(linkLabel("/answer/abc")).toBe("Go to your answer");
    expect(linkLabel("/legal/rules")).toBe("Read the community rules");
    expect(linkLabel("/legal/grievance")).toBe("Complaints and the Grievance Officer");
    expect(linkLabel("/somewhere-new")).toBe("Go there");
  });
});

describe("one notice on the page", () => {
  it("is new until it has been read, and dated in India's time", () => {
    const row = noticeRow(notice());
    expect(row.isNew).toBe(true);
    expect(row.when).toBe("Fri 20 Nov, 5:30 pm");
    expect(row.at).toBe(NOW.toISOString());
    expect(row.link).toBeNull();

    expect(noticeRow(notice({ readAt: NOW })).isNew).toBe(false);
  });

  it("carries its subject and body as the server wrote them, with a link that says where it goes", () => {
    const row = noticeRow(notice({ link: `/chat/${INTRODUCTION_ID}` }));
    expect(row.subject).toBe("Your answer was read");
    expect(row.body).toBe("The person who asked has read your answer.");
    expect(row.link).toEqual({ href: `/chat/${INTRODUCTION_ID}`, label: "Go to the conversation" });
  });

  it("loses a link that would lead out of the app", () => {
    expect(noticeRow(notice({ link: "https://example.com" })).link).toBeNull();
  });
});

describe("the line over the notices", () => {
  it("counts them and the new ones", () => {
    expect(noticesSummary([])).toBe("No notices yet.");
    expect(noticesSummary([{ isNew: false }])).toBe("1 notice, all read.");
    expect(noticesSummary([{ isNew: true }, { isNew: false }, { isNew: true }])).toBe("3 notices, 2 new.");
  });
});
