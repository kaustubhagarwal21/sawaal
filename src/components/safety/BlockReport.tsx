import { ActionForm } from "@/components/ui/ActionForm";
import { buttonClass } from "@/components/ui/Button";
import { SelectField, WritingField } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { REPORT_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";
import { REPORT_DETAILS_MAX_CHARS } from "@/config/rules";

import { blockAction, reportAction } from "./actions";
import { REPORT_FORM_NOTE } from "./sentences";
import { targetFields, type BlockReportTarget } from "./target";

export type { BlockReportTarget };

/**
 * Block and report, beside every person the product shows.
 *
 * A small menu that opens in place, so it works on a phone and without
 * script. Blocking says what it does before it happens, because it cannot
 * be undone. Use `{ kind: "answer", answerId }` when the viewer wrote that
 * answer and is acting against the person who asked it.
 *
 * Pass `introductionId` where the menu sits on an introduction with a member
 * target, so that a report says which introduction it is about and an upheld
 * one can return a fee paid for it. (For an answer target the server finds
 * the introduction itself.)
 *
 * Pass `canBlock={false}` for an answer target whose writer has not been told
 * who asked (`blockThroughAnswerNamesHer`): there Block would not block the
 * person but take his answer back, so the menu offers a report alone rather
 * than call that a block.
 */
export function BlockReport({
  target,
  introductionId,
  canBlock = true,
}: {
  target: BlockReportTarget;
  introductionId?: string;
  canBlock?: boolean;
}) {
  const { kind, id } = targetFields(target);
  // Several menus can sit on one page (one per answer), so every field id names its target.
  const key = `${kind}-${id}`;
  const hidden = (
    <>
      <input type="hidden" name="targetKind" value={kind} />
      <input type="hidden" name="targetId" value={id} />
    </>
  );

  return (
    <details className="text-[0.9375rem]">
      <summary className={buttonClass("quiet", true, "list-none [&::-webkit-details-marker]:hidden")}>
        {canBlock ? "Block or report" : "Report"}
      </summary>

      <div className="mt-2 space-y-6 border-l-2 border-rule py-2 pl-4">
        {canBlock ? (
          <section aria-labelledby={`block-${key}`}>
            <p id={`block-${key}`} className="font-medium">
              Block
            </p>
            <p className="pencil mt-1 max-w-[34rem]">
              Blocking is immediate and private. Neither of you will see the other here again, and any introduction
              between you ends at once. They are not told why. It cannot be undone.
            </p>
            <ActionForm action={blockAction} className="mt-3">
              {hidden}
              <SubmitButton variant="line" small pendingLabel="Blocking">
                Block this person
              </SubmitButton>
            </ActionForm>
          </section>
        ) : null}

        <section aria-labelledby={`report-${key}`}>
          <p id={`report-${key}`} className="font-medium">
            Report
          </p>
          <p className="pencil mt-1 max-w-[34rem]">{REPORT_FORM_NOTE}</p>
          <ActionForm action={reportAction} className="mt-3 space-y-4">
            {hidden}
            {introductionId !== undefined && target.kind === "member" ? (
              <input type="hidden" name="introductionId" value={introductionId} />
            ) : null}
            <SelectField id={`report-category-${key}`} name="category" label="What happened" required defaultValue="">
              <option value="" disabled>
                Choose one
              </option>
              {REPORT_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {REPORT_CATEGORY_LABELS[category]}
                </option>
              ))}
            </SelectField>
            <WritingField
              id={`report-details-${key}`}
              name="details"
              label="In your own words"
              hint={`Optional, up to ${REPORT_DETAILS_MAX_CHARS} characters. Dates and what was said help the person who reads it.`}
              rows={3}
              maxLength={REPORT_DETAILS_MAX_CHARS}
            />
            <SubmitButton variant="line" small pendingLabel="Sending">
              Send the report
            </SubmitButton>
          </ActionForm>
        </section>
      </div>
    </details>
  );
}
