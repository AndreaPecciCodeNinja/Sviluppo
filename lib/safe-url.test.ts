import assert from "node:assert/strict";
import test from "node:test";
import { safeHref } from "./safe-url.ts";

test("accetta i link di ClickUp, Outlook e SharePoint", () => {
  assert.equal(
    safeHref("https://app.clickup.com/t/1amp06q88f6"),
    "https://app.clickup.com/t/1amp06q88f6",
  );
  assert.equal(
    safeHref("https://codeninja365com-my.sharepoint.com/personal/a_pecci_codeninja_it/Documents/nota.md"),
    "https://codeninja365com-my.sharepoint.com/personal/a_pecci_codeninja_it/Documents/nota.md",
  );
  assert.ok(safeHref("https://outlook.office365.com/mail/inbox/id/1"));
});

test("rifiuta schemi e host non previsti", () => {
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("data:text/html,hi"), null);
  assert.equal(safeHref("http://app.clickup.com/t/1"), null);
  assert.equal(safeHref("https://evil.com/app.clickup.com"), null);
  assert.equal(safeHref("https://user:pass@app.clickup.com/t/1"), null);
  assert.equal(safeHref(""), null);
});
