import { expect, it } from "vitest";
import {
  groupedTasks,
  loopAgentStageName,
  readGroups,
  updateGroups,
} from "../automationGroups";
import type { AutomationTask } from "../tauri";

const tasks = [
  { id: "a", name: "LoopAgent·Review", origin: "agent_hub", status: "paused" },
  { id: "b", name: "Backup", origin: "agent_hub", status: "active" },
  { id: "c", name: "LoopAgent: external", origin: "external" },
] as AutomationTask[];

it("starts with local LoopAgent stages and respects manual moves after reload", () => {
  const { rows, groups } = groupedTasks(tasks, null);
  expect(groups).toEqual([{ id: "worker", name: "LoopAgent" }]);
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
it("recognizes both stage prefixes without matching longer names", () => {
  const names = [
    "AiWorker·Review",
    "loopagent: Test",
    "LoopAgents",
    "LoopAgent",
  ];
  const stages = names.map((name, i) => ({ ...tasks[0], id: String(i), name }));
  expect(groupedTasks(stages, null).rows.map((row) => row.group)).toEqual([
    "worker",
    "worker",
    "",
    "worker",
  ]);
  expect(names.map(loopAgentStageName)).toEqual([
    "Review",
    "Test",
    "LoopAgents",
    "LoopAgent",
  ]);
});

it("renames only the built-in default and keeps saved assignments", () => {
  const assignment = { a: "", b: "worker" };
  const load = (name: string) =>
    readGroups(
      JSON.stringify({
        groups: [
          { id: "worker", name },
          { id: "custom", name: "AIWorker" },
        ],
        assignment,
      }),
    );
  expect(load("AIWorker")).toEqual({
    groups: [
      { id: "worker", name: "LoopAgent" },
      { id: "custom", name: "AIWorker" },
    ],
    assignment,
  });
  expect(load("My team")?.groups[0].name).toBe("My team");
});

it("rejects damaged preferences without replacing them", () => {
  expect(() => readGroups('{"groups":[null],"assignment":{}}')).toThrow();
  expect(() => readGroups('{"groups":[],"assignment":{"a":5}}')).toThrow();
});
