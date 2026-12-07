import Link from "next/link";

import { BlockReport } from "@/components/safety/BlockReport";
import { ActionForm } from "@/components/ui/ActionForm";
import { ButtonLink, buttonClass } from "@/components/ui/Button";
import { MarginNote, Simulated, Stamp, Tick } from "@/components/ui/Marks";
import { MarginRow, Written } from "@/components/ui/Paper";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ANSWER_TAG_LABELS, ANSWER_TAGS } from "@/config/options";
import { FOLLOWUP_MAX_CHARS, FOLLOWUP_REPLY_HOURS, OPENING_LINE_MAX_CHARS, TAG_SUPPRESSION_MIN } from "@/config/rules";
import { FOLLOWUP_PRESETS } from "@/content/question-cards";
import { decisionCanChange } from "@/server/answers";
import { DEFAULT_OPENING_LINE } from "@/server/introductions";
import { firstNameOf } from "@/server/profiles";
import type { AnswerForAsker } from "@/server/questions";

import { ChoiceOrOwn } from "../../ask/ChoiceOrOwn";
import { CountedWriting } from "../../ask/CountedWriting";
import { StayingForm } from "../../ask/StayingForm";
import {
  TAG_MARGIN_WORDS,
  answerNote,
  answerState,
  canAskFollowup,
  canIntroduce,
  followupLine,
  introductionLinkLabel,
  isRead,
  justMarked,
  marginWord,
  type AnswerState,
} from "../question-view";

import { decideAction, followupAction, introduceAction, tagAction } from "./actions";
import { TagButton } from "./TagButton";

/** What the writer of an answer will see of her if she introduces herself: the first stage of her profile. */
export type IntroPreview = { firstName: string; age: number; cityName: string; hasPhoto: boolean; lines: string[] };

/** A disclosure whose summary looks like a button: no triangle marker in any browser. */
const SUMMARY_LOOK = "list-none cursor-pointer [&::-webkit-details-marker]:hidden";

/**
 * One answer on her sheet. Her marks (the tick for read, her decision and her
 * tags) are in the margin, in red; the answer is on the ruled side, in ink.
 * Under it are only the things she can still do with it.
 */
export function AnswerRow({
  answer,
  introductionsLeft,
  preview,
  now,
}: {
  answer: AnswerForAsker;
  introductionsLeft: number;
  preview: IntroPreview | null;
  now: Date;
}) {
  const state = answerState(answer);
  // The server gives the name only while she may still see who wrote the answer.
  const firstName = answer.firstName === null ? null : firstNameOf(answer.firstName);
  const note = answerNote(answer, firstName);
  const word = marginWord(state);

  return (
    <MarginRow
      as="li"
      className="arrive"
      margin={
        <>
          {isRead(answer) ? <Tick drawn={justMarked(answer.readAt, now)} /> : null}
          {word ? <MarginNote>{word}</MarginNote> : null}
          {answer.tags.map((tag) => (
            <MarginNote key={tag}>{TAG_MARGIN_WORDS[tag]}</MarginNote>
          ))}
        </>
      }
    >
      <WriterLine answer={answer} firstName={firstName} />
      <Written ruled className="mt-1 pr-4">
        {answer.text}
      </Written>
      {answer.followup ? <FollowupExchange followup={answer.followup} takenBack={answer.takenBack} now={now} /> : null}
      {note ? <p className="pencil mt-2 pr-4">{note}</p> : null}
      {state === "introduced" && answer.introduction ? (
        <p className="mt-1">
          <Link href={`/chat/${answer.introduction.id}`} className="link text-[0.9375rem]">
            {introductionLinkLabel(answer.introduction.status)}
          </Link>
        </p>
      ) : null}
      <Actions
        answer={answer}
        state={state}
        firstName={firstName}
        introductionsLeft={introductionsLeft}
        preview={preview}
        now={now}
      />
    </MarginRow>
  );
}

/** Who wrote it, while she may see that: first name, age and the verified stamp. "Pasted in" is about the words, so it always shows. */
function WriterLine({ answer, firstName }: { answer: AnswerForAsker; firstName: string | null }) {
  if (firstName === null) {
    return answer.pasted ? (
      <p className="text-[0.9375rem]">
        <Simulated>pasted in</Simulated>
      </p>
    ) : null;
  }
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] font-medium">
      <span>
        {firstName}
        {answer.age !== null ? `, ${answer.age}` : ""}
      </span>
      {answer.verified ? <Stamp>verified</Stamp> : null}
      {answer.pasted ? <Simulated>pasted in</Simulated> : null}
    </p>
  );
}

function FollowupExchange({
  followup,
  takenBack,
  now,
}: {
  followup: NonNullable<AnswerForAsker["followup"]>;
  takenBack: boolean;
  now: Date;
}) {
  const sentence = followupLine(followup, takenBack, now);
  return (
    <div className="mt-3 pr-4">
      <p className="pencil">Your follow-up</p>
      <Written className="text-[1rem] leading-7">{followup.text}</Written>
      {followup.reply !== null ? (
        <>
          <p className="pencil mt-2">The reply</p>
          <Written ruled>{followup.reply}</Written>
        </>
      ) : (
        <p className="pencil mt-1">{sentence}</p>
      )}
    </div>
  );
}

function Actions({
  answer,
  state,
  firstName,
  introductionsLeft,
  preview,
  now,
}: {
  answer: AnswerForAsker;
  state: AnswerState;
  firstName: string | null;
  introductionsLeft: number;
  preview: IntroPreview | null;
  now: Date;
}) {
  const blockReport = <BlockReport target={{ kind: "member", memberId: answer.answererId }} />;
  // An answer that went back to its writer, or that he took back, can no
  // longer be decided on, tagged, followed up or introduced through.
  if (state === "timed_out" || state === "taken_back") return <div className="mt-3 pb-2">{blockReport}</div>;

  const mayIntroduce = canIntroduce(answer, introductionsLeft);
  const mayFollowUp = canAskFollowup(answer);
  // A keep can become a pass only within the days it lasts; the server refuses a change after that.
  const mayDecide =
    state === "undecided" || (state === "kept" && decisionCanChange(answer.decidedAt, now));

  return (
    <div className="mt-3 space-y-2 pb-2">
      {mayIntroduce || mayFollowUp || mayDecide ? (
        <div className="flex flex-wrap items-start gap-2">
          {mayIntroduce ? <IntroduceDisclosure answerId={answer.answerId} firstName={firstName} preview={preview} /> : null}
          {mayFollowUp ? <FollowupDisclosure answerId={answer.answerId} /> : null}
          {mayDecide ? <DecideForm answerId={answer.answerId} state={state} /> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Her tags are fixed once she decides, so the toggles are offered only before that (the server refuses after). */}
        {state === "undecided" ? <TagDisclosure answerId={answer.answerId} tags={answer.tags} /> : null}
        {answer.profileOpen ? (
          <ButtonLink href={`/person/${answer.answererId}`} variant="quiet" small>
            Open profile
          </ButtonLink>
        ) : null}
        {blockReport}
      </div>
    </div>
  );
}

/** Keep (only while undecided) and pass. A pass is final; a keep can still become a pass. */
function DecideForm({ answerId, state }: { answerId: string; state: AnswerState }) {
  return (
    <ActionForm action={decideAction}>
      <input type="hidden" name="answerId" value={answerId} />
      <div className="flex flex-wrap gap-2">
        {state === "undecided" ? (
          <SubmitButton variant="line" small name="decision" value="keep">
            Keep
          </SubmitButton>
        ) : null}
        <SubmitButton variant="quiet" small name="decision" value="pass">
          Pass
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

function IntroduceDisclosure({
  answerId,
  firstName,
  preview,
}: {
  answerId: string;
  firstName: string | null;
  preview: IntroPreview | null;
}) {
  const who = firstName ?? "The writer of this answer";
  const photo = preview?.hasPhoto ? " photo," : "";
  return (
    <details className="open:basis-full">
      <summary className={buttonClass("mark", true, SUMMARY_LOOK)}>Introduce myself</summary>
      <div className="mt-3 space-y-3 border-l-2 border-rule pl-3">
        <p className="pencil">
          {who} will see your first name, age,{photo} city and your three lines, with your opening line. What you do,
          where you studied, where you are from and the languages you speak appear only after a yes. A web page cannot
          stop anyone taking a screenshot.
        </p>
        {preview ? <PreviewCard preview={preview} /> : null}
        <ActionForm action={introduceAction}>
          <input type="hidden" name="answerId" value={answerId} />
          <CountedWriting
            id={`opening-${answerId}`}
            name="openingLine"
            label="Your opening line"
            max={OPENING_LINE_MAX_CHARS}
            defaultValue={DEFAULT_OPENING_LINE}
            rows={2}
          />
          <div className="mt-3">
            <SubmitButton variant="mark" small pendingLabel="Introducing">
              Introduce myself
            </SubmitButton>
          </div>
        </ActionForm>
      </div>
    </details>
  );
}

/** Her own profile as the writer of the answer would first see it. */
function PreviewCard({ preview }: { preview: IntroPreview }) {
  return (
    <div className="border border-rule px-3 py-2">
      <p className="pencil">What they will see first</p>
      <p className="text-[0.9375rem] font-medium">
        {preview.firstName}, {preview.age}, {preview.cityName}
      </p>
      {preview.lines.map((line, index) => (
        <Written key={index} className="mt-1 text-[1rem] leading-7">
          {line}
        </Written>
      ))}
    </div>
  );
}

function FollowupDisclosure({ answerId }: { answerId: string }) {
  return (
    <details className="open:basis-full">
      <summary className={buttonClass("line", true, SUMMARY_LOOK)}>Ask one follow-up</summary>
      <div className="mt-3 border-l-2 border-rule pl-3">
        <StayingForm action={followupAction} submitLabel="Send my follow-up" pendingLabel="Sending" variant="line" small>
          <input type="hidden" name="answerId" value={answerId} />
          <ChoiceOrOwn
            idPrefix={`followup-${answerId}`}
            name="followup"
            legend="Your follow-up"
            smallLegend
            options={FOLLOWUP_PRESETS.map((text, index) => ({ value: String(index), label: text }))}
            ownLabel="In my own words"
            textName="followupText"
            textLabel="Your follow-up, in your words"
            max={FOLLOWUP_MAX_CHARS}
          />
          <p className="pencil mt-2">
            You can ask one follow-up on this answer. Its writer has {FOLLOWUP_REPLY_HOURS} hours to reply, still
            without knowing who asked, and replying costs them nothing.
          </p>
        </StayingForm>
      </div>
    </details>
  );
}

/**
 * One-tap tags, offered only while she has not decided on the answer. Each
 * tap sends only the tag tapped; the server turns it on or off against the
 * tags it holds and keeps the others as they were.
 */
function TagDisclosure({ answerId, tags }: { answerId: string; tags: readonly string[] }) {
  return (
    <details className="open:basis-full">
      <summary className={buttonClass("quiet", true, SUMMARY_LOOK)}>{tags.length > 0 ? "Change tags" : "Add a tag"}</summary>
      <ActionForm action={tagAction} className="mt-2">
        <input type="hidden" name="answerId" value={answerId} />
        <div className="flex flex-wrap gap-2">
          {ANSWER_TAGS.map((tag) => (
            <TagButton key={tag} tag={tag} label={ANSWER_TAG_LABELS[tag]} pressed={tags.includes(tag)} />
          ))}
        </div>
        <p className="pencil mt-2">
          Writers never see who tagged what. Tags reach a writer only in their private Readout, added up across
          readers, and only once at least {TAG_SUPPRESSION_MIN} different readers have tagged their answers. You can
          change your tags until you keep, pass or introduce yourself; after that they stay as they are.
        </p>
      </ActionForm>
    </details>
  );
}
