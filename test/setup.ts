import { afterAll, afterEach, beforeEach } from "vitest";

import { closeAllTestDbs, closeTestDbsSinceMark, markTestStart } from "./test-db";

// Every test that asks for a database gets a whole in-memory Postgres.
// Close each one as soon as the test that opened it ends, so that memory is
// given back, and close anything a file opened for itself when the file ends.
beforeEach(() => {
  markTestStart();
});

afterEach(async () => {
  await closeTestDbsSinceMark();
});

afterAll(async () => {
  await closeAllTestDbs();
});
