import assert from "node:assert/strict";
import test from "node:test";
import { groupForAssignees, resolveAndreaIds } from "./group-tasks.ts";

test("riconosce entrambi gli utenti Andrea dallo stesso local-part", () => {
  const ids = resolveAndreaIds(
    { id: 296670692, email: "a.pecci@codeninja.it" },
    [
      { id: 296670692, email: "a.pecci@codeninja.it" },
      { id: 99783086, email: "a.pecci@go2tec.it" },
      { id: 99817983, email: "r.fulgenzi@codeninja.it" },
    ],
  );
  assert.deepEqual(ids.sort((a, b) => a - b), [99783086, 296670692].sort((a, b) => a - b));
});

test("divide le attività in tre gruppi", () => {
  const andrea = [296670692, 99783086];
  assert.equal(groupForAssignees([], andrea), "unassigned");
  assert.equal(groupForAssignees([296670692], andrea), "mine");
  assert.equal(groupForAssignees([99783086, 99817983], andrea), "mine");
  assert.equal(groupForAssignees([99817983], andrea), "others");
});
