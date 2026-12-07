/**
 * Ids of members, questions and answers arrive from addresses and forms that
 * anyone can edit in a browser. Something that is not even shaped like an id
 * matches nothing, and is turned away before it reaches the database, where
 * it would fail as an error instead of finding nothing.
 */

const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isId(value: string): boolean {
  return ID_SHAPE.test(value);
}
