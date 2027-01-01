import { expect, it } from "vitest";
import type { Delivery } from "../model";
import { cachedReply, expectsReply, rememberReply } from "../replyStatus";

it("keeps a verified legacy remote reply across views without caching a terminal screen", () => {
  const row: Delivery = {
    id: crypto.randomUUID(),
    member: "review",
    name: "Review",
    tool: "codex",
    path: "/demo",
    machine: { id: "build", name: "build", session: null },
    state: "sent",
  };
  const reply = { status: "done", output: "verified", structured: true };
  expect(expectsReply(row)).toBe(true);
  rememberReply(row, reply);
  rememberReply(row, { status: "done", output: "raw screen" });
  expect(cachedReply({ ...row })).toEqual(reply);
  expect(cachedReply({ ...row, id: crypto.randomUUID() })).toBeUndefined();
  expect(cachedReply({ ...row, member: "other" })).toBeUndefined();
  expect(expectsReply({ ...row, machine: undefined })).toBe(false);
});
