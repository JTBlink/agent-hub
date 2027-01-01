import { expect, it } from "vitest";
import {
  accept,
  assign,
  leader,
  members,
  progress,
  resolveBlock,
  sampleTickets,
  suggestMembers,
  visibleTickets,
} from "../agentData";
it("keeps the same ticket in the leader and member inbox after recovering a missing receipt", () => {
  const original = sampleTickets.find((t) => t.id === 1416)!;
  const next = resolveBlock(original, "");
  expect(next.blocked).toBe(false);
  expect(next.lane).toBe(original.lane);
  expect(next.log).toHaveLength(1);
  expect(resolveBlock(next, "")).toBe(next);
  for (const id of [leader, "win"])
    expect(visibleTickets(id, [next])).toEqual([next]);
  expect(visibleTickets("linux", [next])).toEqual([]);
  const incomplete = sampleTickets.find((t) => t.id === 1428)!;
  expect(resolveBlock(incomplete, "  ")).toBe(incomplete);
  expect(resolveBlock(incomplete, "版本 4")).toMatchObject({ blocked: false });
});
it("confirms both results for a multi-machine task and keeps the dispatched environments", () => {
  const pair = suggestMembers("让 Windows 验证员和审查员并行核验 R7", members);
  expect(pair.map((p) => p.id)).toEqual(["win", "review"]);
  const job = assign("R7", pair)!;
  expect(job.participants.map((p) => p.host)).toEqual([1, 0]);
  job.participants[1].reported = true;
  expect(progress(job)).toBe(1);
  expect(accept(job).done).toBe(false);
  job.participants[0].reported = true;
  expect(accept(job).done).toBe(true);
  expect(assign("R7", [pair[0], pair[0]])).toBeUndefined();
  expect(
    assign("R7", [pair[0], members.find((m) => m.id === "notes")!]),
  ).toBeUndefined();
  expect(assign(" ", pair)).toBeUndefined();
});
