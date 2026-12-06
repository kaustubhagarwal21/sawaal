/**
 * Does this look like one of the database's ids?
 *
 * Ids arrive from addresses and forms, where anyone can type anything. The
 * database rejects a malformed id with an error rather than "not found", so
 * the screens check the shape first and treat a bad id exactly like an id
 * that belongs to nobody. The check is on shape only: it says nothing about
 * whether the row exists or whose it is, which the server decides.
 */
const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function looksLikeId(value: unknown): value is string {
  return typeof value === "string" && ID_SHAPE.test(value);
}
