// CLI target references are indexes scoped to one canvas revision. Never accept
// raw providers, paths, terminal sessions or executable bindings from an agent.
import {
  bindingKey,
  executable,
  kinds,
  type Binding,
  type Inventory,
  type Plan,
} from "./engine";
import { parsePlan } from "./definitions";

export function canvasData(inventory: Inventory, draft?: Plan) {
  const targets = [...inventory.targets];
  const ids = new Map(targets.map((b, i) => [bindingKey(b), i]));
  function reference(binding: Binding) {
    const key = bindingKey(binding);
    const id = ids.get(key);
    if (id !== undefined) return id;
    const index = targets.push(binding) - 1;
    ids.set(key, index);
    return index;
  }
  const plan = draft && {
    schema: 1,
    name: draft.name,
    machine: draft.machine,
    steps: draft.steps.map(
      ({
        id,
        kind,
        name,
        body,
        next,
        otherwise,
        placement,
        targets,
        resume,
      }) => ({
        id,
        kind,
        name,
        body,
        next,
        otherwise,
        placement,
        targets: targets.map(reference),
        resume,
      }),
    ),
  };
  return {
    plan: plan ?? null,
    machines: inventory.machines.map(({ id, name, online }) => ({
      id,
      name,
      online,
    })),
    targets: targets.map((b, id) => ({
      id,
      name: b.name,
      machine: b.machine,
      available: id < inventory.targets.length,
      ...("task" in b
        ? { kind: "task", revision: b.revision }
        : {
            kind: "agent",
            tool: b.tool,
            project: b.projectName,
            native: b.native,
          }),
    })),
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readCanvasPlan(
  value: unknown,
  inventory: Inventory,
  members: boolean,
  previous?: Plan,
): Plan {
  if (!object(value) || !Array.isArray(value.steps)) throw Error("invalid");
  const raw: unknown[] = value.steps;
  const plan = parsePlan(JSON.stringify(value));
  const machine = value.machine ?? previous?.machine ?? "local";
  if (
    typeof machine !== "string" ||
    (machine !== previous?.machine &&
      !inventory.machines.some((m) => m.id === machine))
  )
    throw Error("changed");
  if (plan.name.length > 120) throw Error("invalid");
  const prior = previous && canvasData(inventory, previous).plan;
  plan.steps.forEach((step, index) => {
    const source = raw[index];
    if (
      !object(source) ||
      step.name.length > 120 ||
      step.body.length > 16000 ||
      (step.kind !== "condition" && source.otherwise !== undefined) ||
      (step.kind === "output" && source.next !== undefined)
    )
      throw Error("invalid");
    const old = previous?.steps.find(
      (s) => s.id === step.id && s.kind === step.kind,
    );
    if (step.kind === "agent" && !members && !old) throw Error("noMembers");
    const placement = source.placement ?? old?.placement ?? "fixed";
    if (
      placement !== "fixed" &&
      placement !== "inherit" &&
      placement !== "auto" &&
      placement !== "upstream"
    )
      throw Error("invalid");
    const resume = source.resume ?? old?.resume ?? false;
    const priorRefs = prior?.steps.find(
      (s) => s.id === step.id && s.kind === step.kind,
    )?.targets;
    const refs = source.targets ?? priorRefs ?? [];
    if (
      !Array.isArray(refs) ||
      new Set(refs).size !== refs.length ||
      (placement === "fixed" && refs.length > 1) ||
      (!executable(step) && (refs.length || placement !== "fixed")) ||
      typeof resume !== "boolean" ||
      (resume && step.kind !== "agent")
    )
      throw Error("bindRequired");
    step.placement = placement;
    if (step.kind === "agent") step.resume = resume;
    step.targets = refs.map((id: unknown) => {
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0)
        throw Error("bindRequired");
      const pos = priorRefs?.indexOf(id) ?? -1;
      const b = inventory.targets[id] ?? old?.targets[pos];
      if (
        !b ||
        (step.kind === "agent") !== "member" in b ||
        (resume && "member" in b && b.native)
      )
        throw Error("bindRequired");
      return b;
    });
  });
  return { ...plan, machine };
}

export const canvasFormat = {
  schema: 1,
  kinds,
  step: "id, kind, name, body (string). Keep existing IDs. Omit next to continue in array order. condition needs distinct next and otherwise paths. End every path with output. Only forward edges. Max 100 reachable steps.",
  binding:
    "Use machine IDs and numeric targets from this context only. placement: fixed (one), inherit, upstream or auto. resume: true only for terminal agent steps. Omit binding fields to retain or use targets: [] to unbind.",
  example: {
    schema: 1,
    name: "Review",
    machine: "local",
    steps: [
      { id: "check", kind: "approval", name: "Review", body: "Approve?" },
      { id: "end", kind: "output", name: "Done", body: "" },
    ],
  },
};
