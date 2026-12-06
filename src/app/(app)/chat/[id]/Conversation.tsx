"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import { WritingField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Marks";
import { MESSAGE_MAX_CHARS } from "@/config/rules";
import { tidy } from "@/lib/text-checks";

import { MessageRows } from "../MessageRows";
import { lastIdOf, mergeMessages, sharePlanText, showsSafetyCard, type MessageLine, type PollReply } from "../messages";
import { sendMessageAction } from "./actions";

/**
 * How often the page asks for new messages while it is on screen. Every few
 * seconds feels live in a conversation between two people without keeping
 * the server busy; nothing is asked while the tab is hidden.
 */
const POLL_EVERY_MS = 4000;

/**
 * An open conversation: the messages, the box to write in, and the
 * "meeting safely" card once the two have written enough to each other.
 *
 * The page draws the messages on the server; this keeps them up to date by
 * asking the polling route for anything newer than the last one it has. If
 * the conversation stops being open (closed, withdrawn, blocked), the page
 * is drawn again from the server, which shows how it ended.
 */
export function Conversation({
  introductionId,
  initialMessages,
  otherName,
  canSend,
}: {
  introductionId: string;
  initialMessages: MessageLine[];
  otherName: string;
  canSend: boolean;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<MessageLine[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  const [problemText, setProblemText] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // The newest message received from the server by polling. Messages sent
  // from this page do not move it: one from the other person may have been
  // stored a moment before ours, and must still be asked for.
  const polledUpTo = useRef(lastIdOf(initialMessages));

  useEffect(() => {
    // A conversation nobody can write in has nothing new to wait for.
    if (!canSend) return;
    let stopped = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(poll, POLL_EVERY_MS);
    }

    async function poll() {
      timer = undefined;
      // A hidden tab asks for nothing; coming back into view starts again.
      if (stopped || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const response = await fetch(`/api/chat/${introductionId}/messages?after=${polledUpTo.current}`, {
          cache: "no-store",
        });
        if (stopped) return;
        if (!response.ok) {
          stopped = true;
          router.refresh();
          return;
        }
        const reply = (await response.json()) as PollReply;
        if (stopped) return;
        if (reply.messages.length > 0) {
          polledUpTo.current = Math.max(polledUpTo.current, lastIdOf(reply.messages));
          setMessages((current) => mergeMessages(current, reply.messages));
        }
        if (reply.status !== "open" || !reply.canSend) {
          stopped = true;
          router.refresh();
          return;
        }
      } catch {
        // A dropped connection: ask again at the next turn.
      } finally {
        inFlight = false;
      }
      if (!stopped) schedule();
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible" && !inFlight) {
        clearTimeout(timer);
        void poll();
      }
    }

    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [introductionId, canSend, router]);

  const length = tidy(draft).length;
  const tooLong = length > MESSAGE_MAX_CHARS;

  function send(sendAnyway: boolean) {
    const body = draft;
    setProblemText(null);
    startTransition(async () => {
      const result = await sendMessageAction(introductionId, body, sendAnyway);
      if (result.kind === "sent") {
        setMessages((current) => mergeMessages(current, [result.message]));
        setDraft("");
        setWarning(null);
      } else if (result.kind === "confirm") {
        setWarning(result.text);
      } else {
        setProblemText(result.text);
      }
    });
  }

  return (
    <div>
      <MessageRows messages={messages} otherName={otherName} />

      {showsSafetyCard(messages.length) ? <SafetyCard otherName={otherName} /> : null}

      {canSend ? (
        <form
          className="border-t border-rule px-4 py-4 sm:px-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (length > 0 && !tooLong && !pending) send(false);
          }}
        >
          <WritingField
            id="message"
            name="message"
            label="Your message"
            rows={3}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setWarning(null);
            }}
          />
          <p className={tooLong ? "mt-1 text-[0.875rem] text-mark" : "pencil mt-1"} aria-live="polite">
            {length} of {MESSAGE_MAX_CHARS} characters
          </p>

          {warning ? (
            <div className="mt-3">
              <Notice problem>
                <p>{warning}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button small disabled={pending} onClick={() => send(true)}>
                    Send anyway
                  </Button>
                  <Button variant="quiet" small onClick={() => setWarning(null)}>
                    Change the message
                  </Button>
                </div>
              </Notice>
            </div>
          ) : null}
          {problemText ? (
            <div className="mt-3">
              <Notice problem>{problemText}</Notice>
            </div>
          ) : null}

          <div className="mt-3">
            <Button type="submit" disabled={pending || length === 0 || tooLong}>
              {pending ? "Sending" : "Send"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="pencil border-t border-rule px-4 py-4 sm:px-6">Messages cannot be sent in this conversation now.</p>
      )}
    </div>
  );
}

/**
 * The "meeting safely" card. The service arranges no meetings, so the most
 * useful thing it can do before a first one is to say the four things that
 * matter and make it easy to tell a friend.
 */
function SafetyCard({ otherName }: { otherName: string }) {
  const plan = sharePlanText(otherName);
  const [copied, setCopied] = useState(false);

  async function copyPlan() {
    try {
      await navigator.clipboard.writeText(plan);
      setCopied(true);
    } catch {
      // Copying can be refused by the browser; the text is on screen to copy by hand.
      setCopied(false);
    }
  }

  return (
    <aside aria-labelledby="meeting-safely" className="notice mx-4 my-4 sm:mx-6">
      <p id="meeting-safely" className="font-medium">
        Meeting safely
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Meet in a public place that you chose.</li>
        <li>Tell a friend who you are meeting, where and when.</li>
        <li>Travel there and back on your own.</li>
        <li>Never send or lend money, however good the reason sounds.</li>
      </ul>
      <p className="mt-3 font-medium">Share my plan</p>
      <p className="mt-1 text-ink-soft">{plan}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button variant="line" small onClick={copyPlan}>
          Copy the text
        </Button>
        {copied ? (
          <span className="pencil" role="status">
            Copied. Fill in the blanks and send it to a friend.
          </span>
        ) : null}
      </div>
      <p className="mt-3">
        <Link href="/legal/safety" className="link">
          More on meeting safely
        </Link>
      </p>
    </aside>
  );
}
