import assert from "node:assert/strict";
import test from "node:test";
import { classifyPageLoad, pageListNote } from "./doc-pages.ts";

test("solo un corpo troppo grande dice che il documento è grande", () => {
  assert.equal(classifyPageLoad("oversize"), "oversized");
  assert.match(pageListNote("oversized") ?? "", /troppo grande/);
});

test("timeout, parse e risposta HTTP non parlano di dimensione", () => {
  assert.equal(classifyPageLoad("failed"), "unavailable");
  const note = pageListNote("unavailable") ?? "";
  assert.match(note, /Pagine non elencate/);
  assert.doesNotMatch(note, /troppo grande/);
  assert.equal(pageListNote("listed"), null);
});
