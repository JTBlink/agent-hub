import { expect, it } from "vitest";
import { canvasData, canvasFormat, readCanvasPlan } from "../canvas";
import { newPlan, portable } from "../definitions";
import { type Inventory, type MemberTarget } from "../engine";

const bot: MemberTarget = {
  name: "Reviewer",
  member: "member-1",
  project: "demo",
  projectName: "Project",
  machine: "local",
  host: "Desktop",
  native: false,
  path: "/private/project",
  session: "private-session",
  tool: "Codex",
};
const inventory: Inventory = {
  machines: [
    { id: "local", name: "Desktop", online: true, session: "private-session" },
  ],
  targets: [
    bot,
    {
      machine: "local",
      host: "Desktop",
      name: "Check",
      task: "agent_hub:check",
      revision: 2,
      provider: "private-binding",
    },
  ],
};

it("round trips bindings by canvas reference, keeping local connection data private", () => {
  const draft = newPlan((k) => k);
  draft.steps[0].targets = [inventory.targets[1]];
  const context = canvasData(inventory, draft);
  expect(JSON.stringify(context)).not.toMatch(/private/);
  expect(context.plan?.steps[0].targets).toEqual([1]);
  const plan = readCanvasPlan(context.plan, inventory, true, draft);
  expect(plan).toEqual(draft);
  const renamed = readCanvasPlan(
    { ...JSON.parse(portable(draft)), name: "Edited" },
    inventory,
    true,
    draft,
  );
  expect(renamed.steps[0].targets).toEqual(draft.steps[0].targets);
  expect(draft.name).not.toBe(renamed.name);
});
it("supports branches, local bindings and session policy without accepting invented targets", () => {
  const [approval, end] = canvasFormat.example.steps;
  const plan = {
    ...canvasFormat.example,
    steps: [
      {
        id: "gate",
        kind: "condition",
        name: "Ready?",
        body: "",
        otherwise: "end",
      },
      {
        id: "analyse",
        kind: "agent",
        name: "Analyse",
        body: "Explain",
        targets: [0],
        placement: "auto",
        resume: true,
      },
      approval,
      end,
    ],
  };
  const result = readCanvasPlan(plan, inventory, true);
  expect(result.steps[1]).toMatchObject({
    targets: [bot],
    placement: "auto",
    resume: true,
  });
  expect(result.steps[0].otherwise).toBe("end");
  expect(() => readCanvasPlan(plan, inventory, false)).toThrow("noMembers");
  for (const targets of [[1], [bot], [0, 0], [700]]) {
    const wrong = {
      ...plan,
      steps: plan.steps.map((s, i) => (i === 1 ? { ...s, targets } : s)),
    };
    expect(() => readCanvasPlan(wrong, inventory, true)).toThrow(
      "bindRequired",
    );
  }
  expect(() =>
    readCanvasPlan(
      { ...plan, steps: [...plan.steps].reverse() },
      inventory,
      true,
    ),
  ).toThrow();
  expect(() =>
    readCanvasPlan({ ...plan, machine: "unknown" }, inventory, true),
  ).toThrow();
});
