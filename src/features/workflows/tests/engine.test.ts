import { describe, expect, it } from "vitest";
import {
  advance,
  bindingKey,
  blankStep,
  emptyBook,
  publish,
  record,
  start,
  validate,
  type Inventory,
  type Flow,
  type Plan,
  type MemberTarget,
  type AutomationTarget,
} from "../engine";
import { parsePlan, portable } from "../definitions";
const member: MemberTarget = {
  name: "A",
  member: "1",
  host: "Host",
  tool: "codex",
  path: "/workspace/example",
  project: "a",
  projectName: "Example",
  machine: "remote:1",
  native: false,
};
const task: AutomationTarget = {
  name: "Build",
  machine: "remote:1",
  host: "Host",
  task: "agent_hub:demo",
  provider: "scope",
  revision: 1,
};
const local = { ...task, host: "Local", machine: "local", provider: undefined };
const inventory: Inventory = {
  machines: [
    { name: "Local", id: "local", online: true },
    { name: "Host", id: member.machine, online: true },
  ],
  targets: [local, task, member],
};
function sample() {
  const agent = {
    ...blankStep("agent", "Fix"),
    body: "Diagnose",
    targets: [member],
  };
  const check = {
    ...blankStep("task", "Test"),
    placement: "upstream" as const,
    targets: [local, task],
  };
  const approval = blankStep("approval", "Approve");
  const output = blankStep("output", "Done");
  const draft: Plan = {
    name: "Review",
    steps: [agent, check, approval, output],
    machine: "local",
  };
  const f: Flow = { draft, id: "1", versions: [] };
  return publish(f, draft);
}
describe("workflow lifecycle", () => {
  it("pins the definition, requires evidence, keeps the same machine, and stops on rejection", () => {
    const f = sample();
    f.draft.steps[0].name = "Edited";
    const run = start(f, true, inventory, []);
    expect(run.plan.steps[0].name).toBe("Fix");
    expect(() => start(f, true, inventory, [run])).toThrow("pendingRun");
    expect(() => advance(run, "passed", "ok", inventory, [])).toThrow();
    const sent = { ...run, status: "verify" as const };
    for (const action of ["refresh", "cancelled", "passed"] as const)
      expect(() => advance(sent, action, "", inventory, [])).toThrow();
    const next = advance(sent, "passed", "commit abc", inventory, []);
    expect(next.binding).toEqual(task);
    const waiting = advance(
      { ...next, status: "verify" },
      "passed",
      "build 123",
      inventory,
      [],
    );
    expect(waiting.status).toBe("approval");
    const rejected = advance(waiting, "rejected", "", inventory, []);
    expect(rejected.status).toBe("rejected");
    expect(rejected.events).toHaveLength(3);
    expect(() => advance(rejected, "approved", "", inventory, [])).toThrow();
    expect(advance(waiting, "approved", "", inventory, []).status).toBe("done");
  });
  it("waits when a host is offline, when membership drifts, or when another run has a claim", () => {
    const f = sample();
    const blocked = start(
      f,
      true,
      { ...inventory, machines: inventory.machines.slice(0, 1) },
      [],
    );
    expect(blocked.status).toBe("waiting");
    for (const change of [
      { member: "2" },
      { path: "/other" },
      { space: "other" },
      { session: "other" },
      { tool: "other" },
    ]) {
      expect(
        advance(
          blocked,
          "refresh",
          "",
          { ...inventory, targets: [{ ...member, ...change }] },
          [],
        ).status,
      ).toBe("waiting");
    }
    const ready = advance(blocked, "refresh", "", inventory, []);
    expect(ready.status).toBe("ready");
    expect(
      start({ ...f, id: "2" }, true, inventory, [
        { ...ready, status: "verify" },
      ]).status,
    ).toBe("waiting");
  });
  it("selects a loaded candidate, never crosses the pinned provider or task version", () => {
    const f = sample();
    const plan = f.draft;
    plan.steps.shift();
    plan.steps[0].placement = "auto";
    const v = publish(f, plan);
    const changed = {
      ...inventory,
      targets: [
        { ...task, revision: 2 },
        { ...task, provider: "new" },
      ],
    };
    expect(start(v, true, changed, []).status).toBe("waiting");
    const one = start(v, true, inventory, []);
    expect(one.binding).toEqual(local);
    expect(
      start({ ...v, id: "2" }, true, inventory, [{ ...one, status: "verify" }])
        .binding,
    ).toEqual(task);
    expect(bindingKey(local)).not.toBe(bindingKey(task));
  });
  it("checks forward branches, simulates the chosen exit and never exports bindings", () => {
    const f = sample();
    const s = blankStep("condition", "Ready?");
    s.otherwise = f.draft.steps.at(-1)!.id;
    f.draft.steps.unshift(s);
    const raw = portable(f.draft);
    expect(raw).not.toMatch(/remote:|workspace|provider|scope|member|target/);
    const plan = parsePlan(raw);
    expect(validate(plan, true)).toBe("bindRequired");
    const draft = start({ ...f, draft: plan }, false, inventory, []);
    expect(
      advance(draft, "no", "", inventory, []).events.map((e) => e.result),
    ).toEqual(["no", "passed"]);
    plan.steps[1].next = s.id;
    expect(validate(plan, false)).toBe("pathError");
    expect(() => parsePlan(portable(plan))).toThrow();
  });
  it("keeps unresolved runs when history rolls over", () => {
    const r = start(sample(), true, inventory, []);
    let db = record(emptyBook(), r);
    for (let i = 0; i < 120; i++)
      db = record(db, { ...r, id: String(i), status: "done" });
    expect(db.runs).toHaveLength(101);
    expect(db.runs.at(-1)).toEqual(r);
  });
});

it("rejects a branch without its required upstream and native resumption", () => {
  const plan = sample().draft;
  plan.steps[0].resume = true;
  expect(validate(plan, true)).toBe("bindRequired");
  plan.steps[0].resume = false;
  const fork = blankStep("condition", "decision");
  fork.otherwise = plan.steps[1].id;
  plan.steps.unshift(fork);
  expect(validate(plan, true)).toBe("bindRequired");
  plan.steps.shift();
  plan.steps[1].targets = [local];
  expect(validate(plan, true)).toBe("bindRequired");
  plan.steps[1] = { ...plan.steps[0], id: "resume", resume: true };
  expect(validate(plan, true)).toBe("");
  plan.steps[1].targets = [{ ...member, native: true }];
  expect(validate(plan, true)).toBe("bindRequired");
});
it("keeps room to resolve a pending run by expiring only old completed history", async () => {
  const { fitBook } = await import("../capacity");
  const r = start(sample(), true, inventory, []);
  const old = {
    ...r,
    id: "old",
    status: "done" as const,
    plan: { ...r.plan, name: "a".repeat(200000) },
  };
  const state = fitBook({ ...emptyBook(), runs: [r, old] }, 120000);
  expect(state.runs).toEqual([r]);
  expect(() => fitBook(state, 1000)).toThrow("WORKFLOW_LIMIT");
});
