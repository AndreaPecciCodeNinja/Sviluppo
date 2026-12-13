import assert from "node:assert/strict";
import test from "node:test";
import { blankJsonStrings } from "./json-strip.ts";

test("svuota il campo content e tiene id e name", () => {
  const raw = '{"id":"p1","name":"Verbale","content":"testo \\"lungo\\" con \\\\ barre"}';
  const parsed = JSON.parse(blankJsonStrings(raw, "content")) as { id: string; name: string; content: string };
  assert.equal(parsed.id, "p1");
  assert.equal(parsed.name, "Verbale");
  assert.equal(parsed.content, "");
});

test("non tocca un campo content che non è una stringa", () => {
  const raw = '{"content":{"id":"x"},"name":"Doc"}';
  assert.equal(blankJsonStrings(raw, "content"), raw);
});
