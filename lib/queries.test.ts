import assert from "node:assert/strict";
import test from "node:test";
import { driveSearchUrl, mailListUrl, nextMailSkip, sanitizeDriveQuery, sanitizeMailSearch } from "./queries.ts";

test("la ricerca vuota o fatta di soli simboli non diventa una query", () => {
  assert.equal(sanitizeDriveQuery("   "), "");
  assert.equal(sanitizeDriveQuery("***"), "");
  assert.equal(sanitizeDriveQuery("contratto 2026"), "contratto 2026");
  assert.equal(sanitizeMailSearch('foo "bar"'), "foo bar");
});

test("carica altri non chiede uno skip che l'API rifiuta", () => {
  assert.deepEqual(nextMailSkip(500, 25, false), { nextSkip: 525, capped: false });
  assert.deepEqual(nextMailSkip(2000, 25, false), { nextSkip: null, capped: true });
  assert.deepEqual(nextMailSkip(0, 10, false), { nextSkip: null, capped: false });
  assert.deepEqual(nextMailSkip(0, 25, true), { nextSkip: null, capped: false });
});

test("gli url di Graph restano sul host di Microsoft", () => {
  const mail = new URL(mailListUrl("inbox", "", 25));
  assert.equal(mail.origin, "https://graph.microsoft.com");
  assert.equal(mail.pathname, "/v1.0/me/mailFolders/inbox/messages");
  assert.equal(mail.searchParams.get("$skip"), "25");

  const drive = new URL(driveSearchUrl("bilancio"));
  assert.equal(drive.origin, "https://graph.microsoft.com");
  assert.match(drive.pathname, /search\(q='bilancio'\)/);
});
