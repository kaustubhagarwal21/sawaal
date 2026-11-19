import type { ReactNode } from "react";

/**
 * Paper: the surfaces everything is written on.
 *
 * Sheet      a sheet of paper lying on the desk; the container for a screen's content
 * Written    words a person wrote, optionally on ruled lines
 * MarginRow  one item with a margin: a reader's marks on the left of the red
 *            line, the writing on the right. Used wherever something written
 *            can be marked (an answer, a message, a line of the Seen-by list).
 */

export function Sheet({
  children,
  className = "",
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "article" | "main" | "form" | "aside";
}) {
  return <Tag className={["sheet", className].filter(Boolean).join(" ")}>{children}</Tag>;
}

/**
 * Words a person wrote (a question, an answer, a message), set in the serif
 * and in ink. With the "ruled" option the words sit on ruled lines, one per
 * line of text.
 */
export function Written({
  children,
  ruled = false,
  className = "",
  as: Tag = "p",
}: {
  children: ReactNode;
  ruled?: boolean;
  className?: string;
  as?: "p" | "div" | "blockquote";
}) {
  return <Tag className={["written", ruled ? "ruled" : "", className].filter(Boolean).join(" ")}>{children}</Tag>;
}

export function MarginRow({
  margin,
  children,
  className = "",
  as: Tag = "div",
}: {
  /** What goes in the margin: a tick, a short note, a time. Leave empty for an unmarked row. */
  margin?: ReactNode;
  children: ReactNode;
  className?: string;
  as?: "div" | "li" | "article";
}) {
  return (
    <Tag className={["margin-row", className].filter(Boolean).join(" ")}>
      <div className="margin">{margin}</div>
      <div className="body">{children}</div>
    </Tag>
  );
}

/** A page's heading and the sentence under it. One per screen. */
export function PageTitle({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="text-[1.75rem] sm:text-[2.125rem]">{title}</h1>
      {children ? <p className="mt-2 max-w-[38rem] text-ink-soft">{children}</p> : null}
    </header>
  );
}
