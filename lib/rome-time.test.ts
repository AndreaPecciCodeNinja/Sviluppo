import assert from "node:assert/strict";
import test from "node:test";
import { addCalendarDays, mondayOf, romeRangeToUtc } from "./rome-time.ts";

test("la settimana di domenica 13 dicembre 2026 inizia lunedì 7", () => {
  assert.equal(mondayOf("2026-12-13"), "2026-12-07");
  assert.equal(addCalendarDays("2026-12-07", 6), "2026-12-13");
});

test("un giorno intero a Roma in inverno è mezzanotte UTC+1", () => {
  const range = romeRangeToUtc("2026-12-13", "2026-12-13");
  assert.deepEqual(range, {
    start: "2026-12-12T23:00:00.000Z",
    end: "2026-12-13T23:00:00.000Z",
  });
});

test("rifiuta un intervallo invertito o troppo lungo", () => {
  assert.equal(romeRangeToUtc("2026-12-20", "2026-12-13"), null);
  assert.equal(romeRangeToUtc("2026-01-01", "2026-04-01"), null);
});
