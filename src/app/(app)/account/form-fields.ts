/**
 * Reading a submitted form. A form can be posted by anyone with anything in
 * it, so a missing field and a field of the wrong kind both read as empty,
 * and the server's rules decide what to do with that.
 */

/** A text field, or "" when it was not sent. */
export function textField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Every value sent under one name, such as the ticked boxes of a list. */
export function textFields(formData: FormData, name: string): string[] {
  return formData.getAll(name).filter((value): value is string => typeof value === "string");
}

/** Whether a tick box was ticked. The boxes on these forms send "yes". */
export function ticked(formData: FormData, name: string): boolean {
  return formData.get(name) === "yes";
}
