import { describe, expect, it } from "vitest";
import {
  advance,
  bindingKey,
  blankStep,
  emptyBook,
  publish,
  record,
  start,
  rehearse,
  retryFailed,
  receipts,
  diagnose,
  validate,
  type Inventory,
  type Flow,
  type Plan,
  type MemberTarget,
  type AutomationTarget,
} from "../engine";
import { insertStep, parsePlan, portable } from "../definitions";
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

it("creates distinct exits and diagnoses the exact step blocking release", () => {
  const plan = sample().draft;
  plan.steps[0].next = plan.steps[1].id;
  const fork = blankStep("condition", "Review?");
  const draft = insertStep(plan, 0, fork, "Skip");
  expect(validate(draft, true)).toBe("");
  expect(draft.steps[0].next).toBe(fork.id);
  expect(draft.steps[1].next).toBe(plan.steps[1].id);
  expect(draft.steps[1].otherwise).toBe(draft.steps.at(-1)?.id);
  expect(plan.steps[0].next).toBe(plan.steps[1].id);
  draft.steps[2].targets = [];
  expect(diagnose(draft, true)).toMatchObject({
    step: { name: "Test" },
    reason: "missingTarget",
  });
  expect(validate(draft, false)).toBe("");
});

it("rehearses just one offline or upstream step without executing later steps", () => {
  const f = sample();
  const inv = { targets: [], machines: [] };
  const run = rehearse(f, f.draft.steps[1].id, inv);
  expect(run).toMatchObject({ live: false, singleStep: true, status: "ready" });
  const done = advance(run, "passed", "", inv, []);
  expect(done.status).toBe("done");
  expect(done.events.map((e) => e.node)).toEqual([f.draft.steps[1].id]);
  expect(start(f, false, inv, []).status).toBe("ready");
  expect(start(f, true, inv, []).status).toBe("waiting");
  expect(() => retryFailed(done, inv, [])).toThrow();
});

it("preserves the published path on retry, without replaying earlier requests or skipping approval", () => {
  const f = sample();
  const first = start(f, true, inventory, []);
  const build = advance(
    { ...first, status: "verify" },
    "passed",
    "commit abc",
    inventory,
    [],
  );
  const failed = advance(
    { ...build, status: "verify" },
    "failed",
    "build 45",
    inventory,
    [],
  );
  const saved = structuredClone(failed);
  const retry = retryFailed(failed, inventory, [failed]);
  expect(failed).toEqual(saved);
  expect(retry).toMatchObject({
    status: "ready",
    node: build.node,
    binding: task,
    version: 1,
    events: [],
    recovery: { source: failed.id, attempt: 2 },
  });
  expect(retry.id).not.toBe(failed.id);
  expect(retry.request).not.toBe(build.request);
  expect(receipts(retry)).toEqual([failed.events[0]]);
  expect(() => retryFailed(failed, inventory, [retry])).toThrow();
  expect(() =>
    retryFailed({ ...failed, status: "verify" }, inventory, []),
  ).toThrow();
  const again = advance(
    { ...retry, status: "verify" },
    "failed",
    "build 46",
    inventory,
    [],
  );
  const third = retryFailed(again, inventory, [failed, again]);
  expect(third.recovery?.attempt).toBe(3);
  expect(receipts(third)).toEqual([failed.events[0]]);
  const approval = advance(
    { ...third, status: "verify" },
    "passed",
    "build 47",
    inventory,
    [],
  );
  expect(approval.status).toBe("approval");
  expect(
    advance(structuredClone(approval), "approved", "", inventory, []).status,
  ).toBe("done");
});

it("pins even an auto-selected failed target on retry and rejects concurrent runs", () => {
  const f = sample();
  f.draft.steps[1].placement = "auto";
  f.draft.steps[1].targets = [task, local];
  const release = publish(f, f.draft);
  const first = start(release, true, inventory, []);
  const run = advance(
    { ...first, status: "verify" },
    "passed",
    "ok",
    inventory,
    [],
  );
  const failed = advance(
    { ...run, status: "verify" },
    "failed",
    "build 48",
    inventory,
    [],
  );
  expect(() => retryFailed(failed, inventory, [first])).toThrow("pendingRun");
  const stale = { ...inventory, targets: [local, { ...task, revision: 2 }] };
  const wait = retryFailed(failed, stale, [failed]);
  expect(wait.status).toBe("waiting");
  expect(advance(wait, "refresh", "", inventory, []).binding).toEqual(task);
});

it("can retry again after stopping an unsent retry, but not after it did any work", () => {
  const first = start(sample(), true, inventory, []);
  const failed = advance(
    { ...first, status: "verify" },
    "failed",
    "build 1",
    inventory,
    [],
  );
  const retry = retryFailed(failed, inventory, [failed]);
  const stopped = advance(retry, "cancelled", "", inventory, []);
  const again = retryFailed(failed, inventory, [stopped, failed]);
  expect(again.status).toBe("ready");
  expect(again.request).not.toBe(retry.request);

  const passed = advance(
    { ...retry, status: "verify" },
    "passed",
    "build 2",
    inventory,
    [],
  );
  const partial = advance(passed, "cancelled", "", inventory, []);
  expect(() => retryFailed(failed, inventory, [partial, failed])).toThrow(
    "notAllowed",
  );
});

it("bounds abandoned rehearsals so they neither block saving nor evict real receipts", async () => {
  const { fitBook } = await import("../capacity");
  const f = sample();
  const failed = {
    ...start(f, true, inventory, []),
    status: "failed" as const,
  };
  let db = record(emptyBook(), failed);
  for (let i = 0; i < 150; i++)
    db = fitBook(record(db, start(f, false, inventory, [])));
  expect(db.runs.filter((r) => !r.live)).toHaveLength(20);
  expect(db.runs.at(-1)).toEqual(failed);
  const big = db.runs.map((r) =>
    r.live ? r : { ...r, plan: { ...r.plan, name: "a".repeat(20000) } },
  );
  const fitted = fitBook({ ...db, runs: big }, 200000);
  expect(fitted.runs.at(-1)).toEqual(failed);
  expect(fitted.runs.length).toBeLessThan(21);
});

it("saves a terminal output request only in the receipt, including a workflow with no dispatch", () => {
  const f = sample();
  const end = blankStep("output", "Report");
  const plan = { ...f.draft, steps: [end] };
  const only = start(publish(f, plan), true, inventory, []);
  const direct = publish(f, { ...plan, steps: [f.draft.steps[0], end] });
  const first = start(direct, true, inventory, []);
  const done = advance(
    { ...first, status: "verify" },
    "passed",
    "verified",
    inventory,
    [],
  );
  const approval = start(
    publish(f, { ...plan, steps: [blankStep("approval", "Review"), end] }),
    true,
    inventory,
    [],
  );
  const approved = advance(approval, "approved", "", inventory, []);
  for (const result of [only, done, approved]) {
    expect(result.status).toBe("done");
    expect(result.request).toBe("");
    expect(result.events.at(-1)?.request).toBeTruthy();
    const ids = result.events.map((r) => r.request);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

it("keeps the original implicit negative exit when inserting into an explicit yes branch", () => {
  const no = blankStep("output", "No");
  const yes = blankStep("output", "Yes");
  const source = { ...blankStep("condition", "Original"), next: yes.id };
  const nested = blankStep("condition", "Nested");
  const plan = insertStep(
    { name: "Review", machine: "local", steps: [source, no, yes] },
    0,
    nested,
    "Skip",
  );
  expect(validate(plan, true)).toBe("");
  expect(plan.steps[0]).toMatchObject({ next: nested.id, otherwise: no.id });
  expect(plan.steps[1].next).toBe(yes.id);
});

it("points to a missing host before diagnosing a resumed session", () => {
  const draft = sample().draft;
  draft.steps[1] = { ...draft.steps[1], placement: "fixed", targets: [local] };
  draft.steps[2] = {
    ...draft.steps[0],
    id: "continue",
    placement: "upstream",
    resume: true,
  };
  expect(diagnose(draft, true)).toMatchObject({
    step: { id: "continue" },
    reason: "missingHost",
  });
});
