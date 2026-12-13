import assert from "node:assert/strict";
import test from "node:test";
import { driveSearchUrl, mailListUrl, sanitizeDriveQuery, sanitizeMailSearch } from "./queries.ts";

test("la ricerca vuota o fatta di soli simboli non diventa una query", () => {
  assert.equal(sanitizeDriveQuery("   "), "");
  assert.equal(sanitizeDriveQuery("***"), "");
  assert.equal(sanitizeDriveQuery("contratto 2026"), "contratto 2026");
  assert.equal(sanitizeMailSearch('foo "bar"'), "foo bar");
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
