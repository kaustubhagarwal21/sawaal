/**
 * The words a member types to confirm that their account should be deleted.
 *
 * Deleting is immediate and cannot be undone, so one tap is not enough: the
 * member types a short sentence that says what is about to happen. The
 * browser uses this to enable the button, and the server checks it again,
 * because a form can be sent without the page.
 *
 * Kept apart from the other account helpers so that the browser can load it
 * without anything else.
 */
export const DELETE_PHRASE = "delete my account";

/**
 * Capitals and extra spaces do not matter. The point is that the member
 * typed the sentence on purpose, not that they typed it perfectly.
 */
export function confirmsDeletion(typed: string): boolean {
  return typed.trim().replace(/\s+/g, " ").toLowerCase() === DELETE_PHRASE;
}

/**
 * Where a member lands once the account is deleted: the front page, signed
 * out, with a flag in the address that says only that, and nothing about who
 * it was. The front page reads the flag and says that it is done.
 */
export const DELETED_FLAG = { name: "account", value: "deleted" } as const;
export const AFTER_DELETION = `/?${DELETED_FLAG.name}=${DELETED_FLAG.value}`;
