import { MarginRow, Written } from "@/components/ui/Paper";

import { timeLabel } from "../introductions/when";
import { byDay, type MessageLine } from "./messages";

/**
 * The conversation as rows on the sheet: the time in the margin, who wrote
 * it, and the words in ink. Used by the live conversation and by the
 * read-only view of one that has ended.
 */
export function MessageRows({ messages, otherName }: { messages: readonly MessageLine[]; otherName: string }) {
  if (messages.length === 0) {
    return <p className="pencil px-4 py-4 sm:px-6">Nothing has been written yet.</p>;
  }

  return (
    <ol aria-label="Messages">
      {byDay(messages).map((group) => (
        <li key={group.day}>
          <p className="pencil border-b border-rule-faint px-4 pb-1 pt-4 sm:px-6">{group.day}</p>
          <ol className="divide-y divide-rule-faint">
            {group.messages.map((message) => (
              <MarginRow
                as="li"
                key={message.id}
                margin={
                  <time dateTime={message.at} className="pencil block text-[0.75rem] leading-4" suppressHydrationWarning>
                    {timeLabel(new Date(message.at))}
                  </time>
                }
              >
                <p className={message.mine ? "text-[0.875rem] text-ink-soft" : "text-[0.875rem] font-medium"}>
                  {message.mine ? "You" : otherName}
                </p>
                <Written className="pr-4">{message.body}</Written>
              </MarginRow>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  );
}
