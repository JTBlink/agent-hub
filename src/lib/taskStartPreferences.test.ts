// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  defaultTaskStartPreferences,
  readIssuePromptTemplate,
  readTaskStartPreferences,
  saveIssuePromptTemplate,
  saveTaskStartPreferences,
} from "./taskStartPreferences";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it("stores each shared Issue template independently and distinguishes default from unset", () => {
  expect(readIssuePromptTemplate("complete")).toBeUndefined();
  expect(saveIssuePromptTemplate("complete", "Deliver after acceptance")).toBe(
    true,
  );
  expect(saveIssuePromptTemplate("refine", "Clarify the criteria")).toBe(true);
  expect(saveIssuePromptTemplate("complete", null)).toBe(true);
  expect(readIssuePromptTemplate("complete")).toBeNull();
  expect(readIssuePromptTemplate("refine")).toBe("Clarify the criteria");
});

it("keeps reusable options scoped to a project and falls back from invalid storage", () => {
  saveTaskStartPreferences("demo", {
    ...defaultTaskStartPreferences,
    session: "runner",
    createNew: true,
    promptTemplate: "Review acceptance",
  });
  expect(readTaskStartPreferences("demo")).toMatchObject({
    session: "runner",
    createNew: true,
    promptTemplate: "Review acceptance",
  });
  expect(readTaskStartPreferences("other").createNew).toBe(false);
  localStorage.setItem(
    "agent-hub.taskStart:demo",
    '{"version":1,"createNew":"true","skills":[null,{},"bad"]}',
  );
  expect(readTaskStartPreferences("demo")).toEqual(defaultTaskStartPreferences);
  localStorage.setItem("agent-hub.taskStart:demo", "not json");
  expect(readTaskStartPreferences("demo")).toEqual(defaultTaskStartPreferences);
});

it("reports a storage failure without breaking the dialog", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage unavailable");
  });
  expect(saveTaskStartPreferences("demo", defaultTaskStartPreferences)).toBe(
    false,
  );
});
