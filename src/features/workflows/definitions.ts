import {
  blankStep,
  kinds,
  validate,
  type Plan,
  type Step,
  type Binding,
} from "./engine";

export type Text = (key: string) => string;
export function newPlan(t: Text): Plan {
  return {
    name: t("untitled"),
    machine: "local",
    steps: [blankStep("task", t("task")), blankStep("output", t("output"))],
  };
}

// Bindings never leave this installation. Import also strips unknown fields, even
// for files crafted with machine or member IDs from an existing installation.
export function portable(plan: Plan) {
  return JSON.stringify(
    {
      schema: 1,
      name: plan.name,
      steps: plan.steps.map(({ id, kind, name, body, next, otherwise }) => ({
        id,
        kind,
        name,
        body,
        next,
        otherwise,
      })),
    },
    null,
    2,
  );
}
export function download(plan: Plan) {
  const url = URL.createObjectURL(
    new Blob([portable(plan)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = plan.name + ".workflow.json";
  a.click();
  URL.revokeObjectURL(url);
}
export function parsePlan(raw: string): Plan {
  if (raw.length > 512 * 1024) throw Error("invalid");
  const data = JSON.parse(raw);
  if (
    data?.schema !== 1 ||
    typeof data.name !== "string" ||
    !Array.isArray(data.steps) ||
    data.steps.length > 100
  )
    throw Error("invalid");
  const steps: Step[] = data.steps.map((s: Step) => {
    if (
      !s ||
      !kinds.includes(s.kind) ||
      typeof s.name !== "string" ||
      typeof s.body !== "string" ||
      typeof s.id !== "string" ||
      ![s.id, s.next, s.otherwise].every(
        (id) =>
          id === undefined ||
          (typeof id === "string" && /^[\w-]{1,64}$/.test(id)),
      )
    )
      throw Error("invalid");
    return {
      ...blankStep(s.kind, s.name),
      id: s.id,
      body: s.body,
      next: s.next,
      otherwise: s.kind === "condition" ? s.otherwise : undefined,
    };
  });
  const plan = { name: data.name, machine: "local", steps };
  if (validate(plan, false)) throw Error("invalid");
  return plan;
}

export function discardStep(plan: Plan, id: string): Plan {
  return {
    ...plan,
    steps: plan.steps
      .filter((s) => s.id !== id)
      .map((s) => ({
        ...s,
        next: s.next === id ? undefined : s.next,
        otherwise: s.otherwise === id ? undefined : s.otherwise,
      })),
  };
}

export function targetLabel(b: Binding, t: Text) {
  return [
    b.host,
    b.name,
    ...("member" in b
      ? [b.tool, b.projectName, t(b.native ? "native" : "terminal")]
      : ["#" + b.revision]),
  ].join(" · ");
}

// Inserting on a branch splices its existing edge. A new condition gets a
// separate negative exit, including when the old destination was explicit.
export function insertStep(
  plan: Plan,
  index: number,
  node: Step,
  negativeName: string,
): Plan {
  const steps = plan.steps.slice();
  const source = steps[index];
  const beforeOutput = source?.kind === "output" && node.kind !== "output";
  const at = beforeOutput ? index : index + 1;
  if (beforeOutput) {
    for (const [i, step] of steps.entries()) {
      if (step.next === source.id || step.otherwise === source.id)
        steps[i] = {
          ...step,
          next: step.next === source.id ? node.id : step.next,
          otherwise: step.otherwise === source.id ? node.id : step.otherwise,
        };
    }
  } else if (
    source?.next &&
    source.kind !== "output" &&
    node.kind !== "output"
  ) {
    node = { ...node, next: source.next };
    // An implicit negative exit still points to the original following step.
    steps[index] = {
      ...source,
      next: node.id,
      otherwise:
        source.kind === "condition"
          ? (source.otherwise ?? steps[at]?.id)
          : source.otherwise,
    };
  }
  if (node.kind === "condition") {
    const negative = blankStep("output", negativeName);
    node = { ...node, otherwise: negative.id };
    steps.push(negative);
  }
  steps.splice(at, 0, node);
  return { ...plan, steps };
}
