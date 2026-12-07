import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BlockReport, type BlockReportTarget } from "@/components/safety/BlockReport";
import { looksLikeId } from "@/components/safety/ids";
import { ActionForm } from "@/components/ui/ActionForm";
import { ButtonLink } from "@/components/ui/Button";
import { CheckField, TextField } from "@/components/ui/Field";
import { Simulated } from "@/components/ui/Marks";
import { PageTitle, Sheet, Written } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { END_REASON_MAX_CHARS, NO_RESPONSE_LOCKOUT_DAYS, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import { listMessages } from "@/server/chat";
import { memberContext } from "@/server/context";
import { getIntroductionFor, respondByFor, type IntroductionDetail } from "@/server/introductions";
import { ordersFor } from "@/server/payments";
import { getProfileFor, type ProfileView } from "@/server/profiles";
import { blockThroughAnswerNamesHer } from "@/server/safety";

import { ConfirmInPlace } from "../../introductions/ConfirmInPlace";
import { myAnswerInIntroduction } from "../../introductions/lookups";
import { endedSentence, metSentence, nameFor, nameToStart, stageOf } from "../../introductions/stages";
import { momentLabel, timeLeftWords } from "../../introductions/when";
import { ProfileCard } from "../../person/ProfileCard";
import { MessageRows } from "../MessageRows";
import { toLine, type MessageLine } from "../messages";
import { feeBackIfYouEnd, feeOffer, paymentLines, refundRule } from "../money";
import { closeAction, markMetAction, respondYesAction, stepBackAction, withdrawAction } from "./actions";
import { Conversation } from "./Conversation";

export const metadata: Metadata = { title: "Introduction" };

/**
 * One introduction, from either side, at whatever stage it has reached:
 * waiting for his response, an open conversation, or over.
 */
export default function IntroductionPage(props: PageProps<"/chat/[id]">) {
  return (
    <Suspense fallback={<SheetSkeleton lines={8} />}>
      <IntroductionScreen params={props.params} />
    </Suspense>
  );
}

async function IntroductionScreen({ params }: { params: PageProps<"/chat/[id]">["params"] }) {
  const { db, member, now } = await memberContext();
  const { id } = await params;
  if (!looksLikeId(id)) notFound();

  // Null for anyone who is not one of the two people in it, and the page
  // does not say whether such an introduction exists.
  const detail = await getIntroductionFor(db, member.userId, id, now);
  if (!detail) notFound();

  // The writer of the answer acts against the person who asked through his
  // own answer, so the menu never needs her id (see BlockReport). He may block
  // her only while this introduction names her to him; once it has ended
  // without his reply he has not been told who she is, and the menu offers a
  // report alone.
  let target: BlockReportTarget | null = null;
  let canBlock = true;
  if (detail.myRole === "answerer") {
    const answerId = await myAnswerInIntroduction(db, member.userId, id);
    if (answerId) {
      target = { kind: "answer", answerId };
      canBlock = await blockThroughAnswerNamesHer(db, member.userId, answerId, now);
    }
  } else if (detail.otherId) {
    target = { kind: "member", memberId: detail.otherId };
  }
  const menu: MenuTarget = target ? { target, canBlock } : null;

  const stage = stageOf(detail.status, respondByFor(detail.createdAt), now);

  if (stage === "waiting" && detail.myRole === "answerer") {
    // Opening the introduction is opening her profile, so it is recorded for her Seen-by list.
    const profile = detail.otherId
      ? await getProfileFor(db, member.userId, detail.otherId, now, { recordView: true })
      : null;
    if (!profile) return <NoLongerAvailable />;
    return <OfferToMe detail={detail} profile={profile} now={now} target={menu} />;
  }

  if (stage === "waiting") return <OfferFromMe detail={detail} target={menu} />;

  const conversation = await listMessages(db, member.userId, id, {}, now);
  const payment =
    detail.myRole === "answerer"
      ? paymentLines(await ordersFor(db, member.userId), id, detail.otherFirstName, stage === "open")
      : null;

  if (stage === "open" && conversation.ok) {
    return (
      <OpenConversation
        detail={detail}
        messages={conversation.messages.map(toLine)}
        canSend={conversation.canSend}
        payment={payment}
        target={menu}
      />
    );
  }

  return (
    <Ended
      detail={detail}
      conversation={
        conversation.ok
          ? { ok: true, messages: conversation.messages.map(toLine) }
          : { ok: false, message: conversation.message }
      }
      payment={payment}
      target={menu}
    />
  );
}

// ------------------------------------------------------------ shared pieces

/** The question and the answer the introduction came from. */
function WhereItStarted({ detail }: { detail: IntroductionDetail }) {
  const asker = detail.myRole === "asker";
  return (
    <div className="border-t border-rule px-4 py-4 first:border-t-0 sm:px-6">
      <p className="pencil">{asker ? "Your question" : "The question you answered"}</p>
      <Written className="mt-1">{detail.questionText}</Written>
      <p className="pencil mt-3">{asker ? `${nameToStart(detail.otherFirstName)}'s answer` : "Your answer"}</p>
      <Written ruled className="mt-1 pr-2">
        {detail.answerText}
      </Written>
    </div>
  );
}

/** An optional note for the people who run the service. The other person never sees it. */
function ReasonField({ id }: { id: string }) {
  return (
    <TextField
      id={id}
      name="reason"
      label="A reason, for the people who run the service (optional)"
      hint={`The other person never sees it. Up to ${END_REASON_MAX_CHARS} characters.`}
      maxLength={END_REASON_MAX_CHARS}
      autoComplete="off"
    />
  );
}

/** What the menu is aimed at, and whether it may offer a block (see `IntroductionScreen`). Null for no menu. */
type MenuTarget = { target: BlockReportTarget; canBlock: boolean } | null;

/**
 * Block or report the other person. The page is about one introduction, so a
 * report from here says which, and an upheld one can return a fee paid for it.
 */
function Menu({ target, introductionId }: { target: MenuTarget; introductionId: string }) {
  return target ? (
    <BlockReport target={target.target} canBlock={target.canBlock} introductionId={introductionId} />
  ) : null;
}

type Payment = { paid: boolean; lines: string[] } | null;

/** For the one who said yes: what it cost and whether it came back. Test money is labelled as such. */
function PaymentLines({ payment }: { payment: Payment }) {
  if (!payment) return null;
  return (
    <div className="space-y-1">
      {payment.paid ? <Simulated>Test payment: no money moved</Simulated> : null}
      {payment.lines.map((line) => (
        <p key={line} className="text-ink-soft">
          {line}
        </p>
      ))}
    </div>
  );
}

function MetSection({ detail, canSay }: { detail: IntroductionDetail; canSay: boolean }) {
  const met = metSentence(detail.metByMe, detail.metByOther, detail.otherFirstName);
  if (!canSay || detail.metByMe) return met ? <p>{met}</p> : null;
  return (
    <div>
      {met ? <p className="mb-2">{met}</p> : null}
      <p className="pencil mb-2 max-w-[34rem]">
        Have you met in person? Say so here. First meetings are the number this service is judged by.
      </p>
      <ActionForm action={markMetAction.bind(null, detail.id)}>
        <SubmitButton variant="line" small pendingLabel="Saving">
          We met
        </SubmitButton>
      </ActionForm>
    </div>
  );
}

function NoLongerAvailable() {
  return (
    <>
      <PageTitle title="This introduction is no longer available">It can no longer be answered.</PageTitle>
      <ButtonLink href="/introductions" variant="line">
        Go to your introductions
      </ButtonLink>
    </>
  );
}

// ------------------------------------------- waiting, seen by the answerer

function OfferToMe({
  detail,
  profile,
  now,
  target,
}: {
  detail: IntroductionDetail;
  profile: ProfileView;
  now: Date;
  target: MenuTarget;
}) {
  const name = nameFor(detail.otherFirstName);
  const respondBy = respondByFor(detail.createdAt);
  const left = timeLeftWords(respondBy, now);
  const offer = detail.fee ? feeOffer(detail.fee) : null;

  return (
    <>
      <PageTitle title={`${nameToStart(detail.otherFirstName)} would like to meet you`}>
        They read your answer and introduced themselves. Say yes to start a conversation, or step back.
      </PageTitle>

      <Sheet>
        <ProfileCard view={profile} />
        {detail.openingLine ? (
          <div className="border-t border-rule px-4 py-4 sm:px-6">
            <p className="pencil">What {name} wrote to you</p>
            <Written className="mt-1">{detail.openingLine}</Written>
          </div>
        ) : null}
        <WhereItStarted detail={detail} />
      </Sheet>

      <section aria-labelledby="say-yes" className="mt-8">
        <h2 id="say-yes" className="mb-3 text-[1.375rem]">
          Say yes
        </h2>
        <Sheet className="px-4 py-4 sm:px-6">
          <ActionForm action={respondYesAction.bind(null, detail.id)} className="space-y-4">
            {/* The price shown here goes back with the yes, so he is never charged anything but this. */}
            {detail.fee ? <input type="hidden" name="feeBasis" value={detail.fee.basis} /> : null}
            {offer === null ? null : offer.free ? (
              <p>{offer.sentence}</p>
            ) : (
              <>
                <div className="space-y-2 border border-dashed border-graphite px-3 py-3">
                  <Simulated>Test checkout</Simulated>
                  <p>
                    {offer.sentence} This is a test checkout: no money moves and nothing is charged to anyone.
                  </p>
                </div>
                {offer.waiverAvailable ? (
                  <CheckField id="useWaiver" name="useWaiver" value="yes" hint={offer.waiverHint}>
                    Use my free introduction for this year
                  </CheckField>
                ) : null}
              </>
            )}
            <SubmitButton pendingLabel="Saying yes">Say yes</SubmitButton>
          </ActionForm>
        </Sheet>
      </section>

      <section className="mt-6">
        <ConfirmInPlace label="Step back">
          <p className="pencil max-w-[34rem]">
            Stepping back costs nothing. {nameToStart(detail.otherFirstName)} is told only that you did not take up
            the introduction, and you will no longer see their profile.
          </p>
          <ActionForm action={stepBackAction.bind(null, detail.id)}>
            <SubmitButton small pendingLabel="Stepping back">
              Step back from this introduction
            </SubmitButton>
          </ActionForm>
        </ConfirmInPlace>
      </section>

      <div className="mt-8 max-w-[36rem] space-y-2 text-ink-soft">
        <p>
          You have {RESPONSE_WINDOW_HOURS} hours from the introduction to say yes or step back: until{" "}
          {momentLabel(respondBy)}
          {left ? `, ${left} from now` : ""}. If the time runs out without a word, you cannot write new answers for{" "}
          {NO_RESPONSE_LOCKOUT_DAYS} days.
        </p>
        {offer !== null && !offer.free ? <p>{refundRule(detail.otherFirstName)}</p> : null}
        <p className="pencil">A web page cannot stop screenshots. What {name} has shown you is for you alone.</p>
      </div>

      <div className="mt-6">
        <Menu target={target} introductionId={detail.id} />
      </div>
    </>
  );
}

// ---------------------------------------------- waiting, seen by the asker

function OfferFromMe({ detail, target }: { detail: IntroductionDetail; target: MenuTarget }) {
  const Name = nameToStart(detail.otherFirstName);
  return (
    <>
      <PageTitle title={`Waiting for ${nameFor(detail.otherFirstName)}`}>
        You introduced yourself. {Name} can see a little of your profile until they say yes or step back.
      </PageTitle>

      <Sheet>
        {detail.openingLine ? (
          <div className="px-4 py-4 sm:px-6">
            <p className="pencil">What you wrote</p>
            <Written className="mt-1">{detail.openingLine}</Written>
          </div>
        ) : null}
        <WhereItStarted detail={detail} />
        <div className="border-t border-rule px-4 py-4 sm:px-6">
          <p>
            {Name} has until {momentLabel(respondByFor(detail.createdAt))} to say yes or step back. There is no clock
            on you.
          </p>
          {detail.otherId ? (
            <p className="mt-2">
              <Link href={`/person/${detail.otherId}`} className="link">
                Open their profile
              </Link>
            </p>
          ) : null}
        </div>
      </Sheet>

      <section className="mt-6">
        <ConfirmInPlace label="Withdraw">
          <p className="pencil max-w-[34rem]">
            You can withdraw at any time. {Name} will no longer see your profile, and is told only that the
            introduction was withdrawn.
          </p>
          <ActionForm action={withdrawAction.bind(null, detail.id)} className="space-y-3">
            <ReasonField id="withdraw-reason" />
            <SubmitButton small pendingLabel="Withdrawing">
              Withdraw the introduction
            </SubmitButton>
          </ActionForm>
        </ConfirmInPlace>
      </section>

      <div className="mt-6">
        <Menu target={target} introductionId={detail.id} />
      </div>
    </>
  );
}

// ---------------------------------------------------- an open conversation

function OpenConversation({
  detail,
  messages,
  canSend,
  payment,
  target,
}: {
  detail: IntroductionDetail;
  messages: MessageLine[];
  canSend: boolean;
  payment: Payment;
  target: MenuTarget;
}) {
  const Name = nameToStart(detail.otherFirstName);
  return (
    <>
      <PageTitle title={Name}>
        {detail.myRole === "asker"
          ? "You introduced yourself and they said yes. The conversation is open."
          : "They introduced themselves and you said yes. The conversation is open."}
      </PageTitle>

      <Sheet>
        <WhereItStarted detail={detail} />
        <div className="border-t border-rule">
          <Conversation
            key={detail.id}
            introductionId={detail.id}
            initialMessages={messages}
            otherName={Name}
            canSend={canSend}
          />
        </div>
      </Sheet>

      <div className="mt-6 space-y-6">
        <MetSection detail={detail} canSay={detail.mayMarkMet} />
        <PaymentLines payment={payment} />
        {detail.otherId ? (
          <p>
            <Link href={`/person/${detail.otherId}`} className="link">
              Open their profile
            </Link>
          </p>
        ) : null}

        <div className="space-y-3">
          <ConfirmInPlace label="Close this conversation">
            <p className="pencil max-w-[34rem]">
              The conversation ends for both of you, and neither of you can see the other any longer. {Name} is told
              only that it has ended.{detail.myRole === "asker" ? ` ${feeBackIfYouEnd()}` : null}
            </p>
            <ActionForm action={closeAction.bind(null, detail.id)} className="space-y-3">
              <ReasonField id="close-reason" />
              <SubmitButton small pendingLabel="Closing">
                Close the conversation
              </SubmitButton>
            </ActionForm>
          </ConfirmInPlace>

          {detail.myRole === "asker" ? (
            <ConfirmInPlace label="Withdraw the introduction">
              <p className="pencil max-w-[34rem]">
                You can withdraw at any time. {Name} loses your profile and this conversation at once, and is told
                only that the introduction was withdrawn. {feeBackIfYouEnd()}
              </p>
              <ActionForm action={withdrawAction.bind(null, detail.id)} className="space-y-3">
                <ReasonField id="withdraw-reason" />
                <SubmitButton small pendingLabel="Withdrawing">
                  Withdraw the introduction
                </SubmitButton>
              </ActionForm>
            </ConfirmInPlace>
          ) : null}
        </div>

        <Menu target={target} introductionId={detail.id} />
      </div>
    </>
  );
}

// ------------------------------------------------------------------- ended

function Ended({
  detail,
  conversation,
  payment,
  target,
}: {
  detail: IntroductionDetail;
  conversation: { ok: true; messages: MessageLine[] } | { ok: false; message: string };
  payment: Payment;
  target: MenuTarget;
}) {
  const Name = nameToStart(detail.otherFirstName);
  // Still marked open, but this member can no longer read it (a block, or an
  // account taken down for review): say only that it is not available.
  const sentence =
    detail.status === "open"
      ? "This conversation is not available now."
      : endedSentence(detail.status, detail.myRole, detail.otherFirstName);
  return (
    <>
      <PageTitle title={Name}>{sentence}</PageTitle>

      <Sheet>
        <WhereItStarted detail={detail} />
        <div className="border-t border-rule">
          {conversation.ok ? (
            <MessageRows messages={conversation.messages} otherName={Name} />
          ) : (
            <p className="px-4 py-4 text-ink-soft sm:px-6">{conversation.message}</p>
          )}
        </div>
      </Sheet>

      <div className="mt-6 space-y-6">
        {/* Only after a conversation that took place and was not ended by a block or a suspension, and never to someone who has since blocked the other: the server's rule (mayMarkMetOn). */}
        <MetSection detail={detail} canSay={detail.status === "closed" && detail.mayMarkMet} />
        <PaymentLines payment={payment} />
        <Menu target={target} introductionId={detail.id} />
      </div>
    </>
  );
}
