import { expect, it } from "vitest";
import { groupedTasks, readGroups, updateGroups } from "../automationGroups";
import type { AutomationTask } from "../tauri";

const tasks = [
  { id: "a", name: "AiWorker·Review", origin: "agent_hub", status: "paused" },
  { id: "b", name: "Backup", origin: "agent_hub", status: "active" },
  { id: "c", name: "AIWorker: external", origin: "external" },
] as AutomationTask[];

it("starts with local AIWorker stages and respects manual moves after reload", () => {
  const { rows, groups } = groupedTasks(tasks, null);
  expect(rows.map((r) => r.group)).toEqual(["worker", ""]);
  const edited = updateGroups(
    groups,
    { a: "worker", missing: "worker" },
    { id: "custom", name: "Review" },
    ["a", "b"],
    ["a", "b"],
  );
  expect(edited.assignment.missing).toBe("worker");
  const restored = groupedTasks(tasks, readGroups(JSON.stringify(edited)));
  expect(restored.rows.map((r) => r.group)).toEqual(["custom", "custom"]);
  const removed = updateGroups(
    edited.groups,
    edited.assignment,
    { id: "custom", name: "" },
    [],
    ["a", "b"],
  );
  expect(
    groupedTasks(tasks, removed).rows.map((r) => [r.group, r.status]),
  ).toEqual([
    ["", "paused"],
    ["", "active"],
  ]);
});
it("rejects damaged preferences without replacing them", () => {
  expect(() => readGroups('{"groups":[null],"assignment":{}}')).toThrow();
  expect(() => readGroups('{"groups":[],"assignment":{"a":5}}')).toThrow();
});
