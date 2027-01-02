// Portable definitions carry instructions. Only a local, reviewed binding can start work.
export interface Target {
  machine: string;
  host: string;
  name: string;
}
export interface AutomationTarget extends Target {
  task: string;
  revision: number;
  provider?: string;
}
export interface MemberTarget extends Target {
  member: string;
  project: string;
  projectName: string;
  tool: string;
  path: string;
  space?: string;
  session?: string | null;
  native: boolean;
}
export type Binding = AutomationTarget | MemberTarget;
export type Placement = "fixed" | "inherit" | "upstream" | "auto";
export const kinds = [
  "task",
  "agent",
  "condition",
  "approval",
  "output",
] as const;
export type Kind = (typeof kinds)[number];
export interface Step {
  id: string;
  kind: Kind;
  name: string;
  body: string;
  placement: Placement;
  targets: Binding[];
  resume?: boolean;
  next?: string;
  otherwise?: string;
}
export interface Plan {
  name: string;
  machine: string;
  steps: Step[];
}
export interface Flow {
  id: string;
  draft: Plan;
  versions: { at: number; plan: Plan }[];
}
export interface Machine {
  id: string;
  name: string;
  online: boolean;
  session?: string | null;
}
export interface Inventory {
  machines: Machine[];
  targets: Binding[];
}
export interface Receipt {
  node: string;
  request: string;
  sentAt?: number;
  baseline?: { ids: string[]; last: string | null } | null;
  at: number;
  binding?: Binding;
  result:
    "passed" | "failed" | "yes" | "no" | "approved" | "rejected" | "cancelled";
  note: string;
}
export interface Run {
  id: string;
  flowId: string;
  // Reference prior receipts separately. The journal only accepts each real request once.
  recovery?: {
    source: string;
    attempt: number;
    completed: Receipt[];
    failedRequests?: string[];
    target: Binding;
  };
  singleStep?: boolean;
  version: number;
  live: boolean;
  at: number;
  plan: Plan;
  node: string;
  request: string;
  sentAt?: number;
  baseline?: { ids: string[]; last: string | null } | null;
  binding?: Binding;
  status:
    | "waiting"
    | "ready"
    | "verify"
    | "condition"
    | "approval"
    | "done"
    | "failed"
    | "rejected"
    | "cancelled";
  events: Receipt[];
}
export interface Book {
  schema: 1;
  flows: Flow[];
  runs: Run[];
}
export interface Snapshot {
  revision: number;
  data: Book;
}
export const emptyBook = (): Book => ({ schema: 1, flows: [], runs: [] });
export const executable = (s: Step) => s.kind === "task" || s.kind === "agent";
export const finished = (r: Run) =>
  ["done", "failed", "cancelled", "rejected"].includes(r.status);
export function bindingKey(b: Binding) {
  return JSON.stringify([
    b.machine,
    b.name,
    ...("task" in b
      ? [b.task, b.revision, b.provider]
      : [b.member, b.project, b.tool, b.path, b.space, b.session, b.native]),
  ]);
}
export function blankStep(kind: Kind, name: string): Step {
  return {
    id: crypto.randomUUID(),
    kind,
    name,
    body: "",
    placement: "fixed",
    targets: [],
  };
}
export function nextStep(plan: Plan, step: Step, positive = true) {
  const index = plan.steps.findIndex((s) => s.id === step.id);
  if (step.kind === "output") return;
  const id = positive ? step.next : step.otherwise;
  return id ? plan.steps.find((s) => s.id === id) : plan.steps[index + 1];
}
export interface PlanIssue {
  code: "invalid" | "pathError" | "bindRequired";
  step?: Step;
  reason?: string;
}

export function validate(plan: Plan, live: boolean): string {
  return diagnose(plan, live)?.code ?? "";
}

export function diagnose(plan: Plan, live: boolean): PlanIssue | undefined {
  if (!plan.name.trim() || !plan.steps.length || plan.steps.length > 100)
    return { code: "invalid" };
  const seen = new Set<string>(),
    reachable = new Set([plan.steps[0].id]);
  for (const s of plan.steps) {
    if (!s.name.trim() || !s.id || seen.has(s.id) || !reachable.has(s.id))
      return {
        code: "invalid",
        step: s,
        reason: !s.name.trim() ? "missingName" : "disconnected",
      };
    seen.add(s.id);
    if (s.kind === "output") continue;
    const next = nextStep(plan, s);
    if (!next || seen.has(next.id)) return { code: "pathError", step: s };
    reachable.add(next.id);
    if (s.kind === "condition") {
      const no = nextStep(plan, s, false);
      if (!no || no === next || seen.has(no.id))
        return { code: "pathError", step: s };
      reachable.add(no.id);
    }
    if (!live || !executable(s)) continue;
    if (!s.targets.length)
      return { code: "bindRequired", step: s, reason: "missingTarget" };
    if (s.kind === "agent" && !s.body.trim())
      return { code: "bindRequired", step: s, reason: "missingInstruction" };
    if (
      (s.placement === "fixed" && s.targets.length !== 1) ||
      (s.placement === "inherit" &&
        !s.targets.some((t) => t.machine === plan.machine)) ||
      (s.placement === "upstream" &&
        !plan.steps.slice(0, plan.steps.indexOf(s)).some(executable)) ||
      s.targets.some((b) =>
        s.kind === "agent" ? !("member" in b) : !("task" in b),
      )
    )
      return { code: "bindRequired", step: s };
  }
  if (live) return invalidPath(plan);
}
export function receipts(run: Run) {
  return [...(run.recovery?.completed ?? []), ...run.events];
}
export function priorMember(run: Run, member: MemberTarget) {
  return receipts(run)
    .reverse()
    .find(
      (e) =>
        e.result === "passed" &&
        e.binding &&
        bindingKey(e.binding) === bindingKey(member),
    );
}
export function choose(
  run: Run,
  step: Step,
  inventory: Inventory,
  active: Run[],
) {
  const previous = receipts(run)
    .reverse()
    .find((e) => e.binding)?.binding;
  const host =
    step.placement === "upstream"
      ? previous?.machine
      : step.placement === "inherit"
        ? run.plan.machine
        : undefined;
  if (step.placement === "upstream" && !host) return;
  const busy = active
    .filter(
      (r) => r.live === run.live && r.id !== run.id && r.status === "verify",
    )
    .map((r) => r.binding);
  const used = (t: Binding) =>
    busy.filter((b) => b?.machine === t.machine).length;
  const pinned = run.events.length === 0 ? run.recovery?.target : undefined;
  const candidates = step.targets.filter((t) => {
    if (pinned && bindingKey(t) !== bindingKey(pinned)) return false;
    if (host && t.machine !== host) return false;
    if (step.resume && "member" in t && !priorMember(run, t)) return false;
    if (!inventory.machines.some((m) => m.id === t.machine && m.online))
      return false;
    if (
      busy.some(
        (b) =>
          b &&
          b.machine === t.machine &&
          ("task" in b
            ? "task" in t && b.task === t.task
            : "member" in t && b.member === t.member),
      )
    )
      return false;
    return inventory.targets.some((b) => bindingKey(b) === bindingKey(t));
  });
  return candidates.sort((a, b) => used(a) - used(b))[0];
}
function enter(run: Run, step: Step, inventory: Inventory, active: Run[]): Run {
  const base = {
    ...run,
    node: step.id,
    request: crypto.randomUUID(),
    binding: undefined,
  };
  if (step.kind === "approval" || step.kind === "condition")
    return { ...base, status: step.kind };
  if (step.kind === "output")
    return {
      ...base,
      status: "done",
      // Only the receipt owns this ID. Keeping it active too makes the journal reject the final save.
      request: "",
      events: [...base.events, receipt(base, "passed", step.body)],
    };
  const binding = choose(run, step, inventory, active);
  return {
    ...base,
    binding,
    status: binding || !run.live ? "ready" : "waiting",
  };
}
export function hasPendingRun(runs: Run[], flowId: string) {
  return runs.some((r) => r.live && r.flowId === flowId && !finished(r));
}
export function start(
  flow: Flow,
  live: boolean,
  inventory: Inventory,
  active: Run[],
  version = flow.versions.length,
): Run {
  const plan = live ? flow.versions[version - 1]?.plan : flow.draft;
  if (!plan) throw Error("publishFirst");
  const error = validate(plan, live);
  if (error) throw Error(error);
  if (live && hasPendingRun(active, flow.id)) throw Error("pendingRun");
  const run: Run = {
    id: crypto.randomUUID(),
    flowId: flow.id,
    plan: structuredClone(plan),
    version: live ? version : 0,
    live,
    at: Date.now(),
    events: [],
    node: "",
    request: "",
    status: "waiting",
  };
  return enter(run, run.plan.steps[0], inventory, active);
}
function receipt(r: Run, result: Receipt["result"], note: string): Receipt {
  return {
    node: r.node,
    request: r.request,
    sentAt: r.sentAt,
    baseline: r.baseline,
    at: Date.now(),
    binding: r.binding,
    result,
    note,
  };
}
export function advance(
  r: Run,
  action: Receipt["result"] | "refresh",
  note: string,
  inventory: Inventory,
  active: Run[],
): Run {
  if (finished(r)) throw Error("finished");
  const step = r.plan.steps.find((s) => s.id === r.node)!;
  if (action === "refresh" && (r.status === "waiting" || r.status === "ready"))
    return enter(r, step, inventory, active);
  const allowed =
    action === "cancelled"
      ? r.status !== "verify"
      : r.status === "approval"
        ? action === "approved" || action === "rejected"
        : r.status === "condition"
          ? action === "yes" || action === "no"
          : (r.live
              ? r.status === "verify" && !!note.trim()
              : r.status === "ready") &&
            (action === "passed" || action === "failed");
  if (!allowed || action === "refresh") throw Error("notAllowed");
  const next = {
    ...r,
    events: [...r.events, receipt(r, action, note.trim())],
    request: "",
    sentAt: undefined,
    baseline: undefined,
    binding: undefined,
  };
  if (action === "cancelled" || action === "failed" || action === "rejected")
    return { ...next, status: action };
  if (r.singleStep && !r.live) return { ...next, status: "done" };
  const target = nextStep(r.plan, step, action !== "no");
  if (!target) throw Error("pathError");
  return enter(next, target, inventory, active);
}
// A single-step rehearsal never uses the dispatch port or sends a message.
export function rehearse(flow: Flow, id: string, inventory: Inventory): Run {
  const step = flow.draft.steps.find((s) => s.id === id);
  if (!step || !step.name.trim()) throw Error("invalid");
  const copy = structuredClone(step);
  const run: Run = {
    id: crypto.randomUUID(),
    flowId: flow.id,
    version: 0,
    live: false,
    singleStep: true,
    at: Date.now(),
    plan: { ...flow.draft, steps: [copy] },
    node: id,
    request: "",
    status: "ready",
    events: [],
  };
  return enter(run, copy, inventory, []);
}

// A claimed step cannot be cancelled, so a lone cancellation means no dispatch.
const stoppedUnsent = (r: Run) =>
  r.status === "cancelled" && r.events.length === 1;
// A retry stopped before its first dispatch did no work, so it must not use up
// the source.
export function hasRetry(runs: Run[], source: string) {
  return runs.some((r) => r.recovery?.source === source && !stoppedUnsent(r));
}

export function retryFailed(
  previous: Run,
  inventory: Inventory,
  active: Run[],
): Run {
  const end = previous.events.at(-1);
  const step = previous.plan.steps.find((s) => s.id === previous.node);
  if (
    previous.status !== "failed" ||
    end?.result !== "failed" ||
    end.node !== previous.node ||
    !step ||
    !executable(step) ||
    !previous.live ||
    !end.binding ||
    hasRetry(active, previous.id)
  )
    throw Error("notAllowed");
  if (hasPendingRun(active, previous.flowId)) throw Error("pendingRun");
  const recovery = {
    source: previous.id,
    attempt: (previous.recovery?.attempt ?? 1) + 1,
    completed: receipts(previous).slice(0, -1),
    target: end.binding,
    failedRequests: step.resume
      ? [
          ...(previous.events.length === 1
            ? (previous.recovery?.failedRequests ?? [])
            : []),
          end.request,
        ]
      : undefined,
  };
  return enter(
    {
      ...previous,
      id: crypto.randomUUID(),
      at: Date.now(),
      recovery,
      events: [],
      sentAt: undefined,
      baseline: undefined,
    },
    step,
    inventory,
    active,
  );
}
export const keptReceipts = 100;
export const keptRehearsals = 20;
export function record(data: Book, run: Run): Book {
  const rows = [run, ...data.runs.filter((r) => r.id !== run.id)];
  let done = 0,
    trials = 0;
  // Rehearsals are disposable, even unfinished. They must never crowd out the
  // receipts of real runs or use up the space kept for pending ones.
  return {
    ...data,
    runs: rows.filter((r) =>
      r.live
        ? !finished(r) || ++done <= keptReceipts
        : ++trials <= keptRehearsals,
    ),
  };
}
// Receipts only make sense next to the plan they ran, so they go together.
export function removeFlow(data: Book, id: string): Book {
  if (hasPendingRun(data.runs, id)) throw Error("pendingRun");
  return {
    ...data,
    flows: data.flows.filter((f) => f.id !== id),
    runs: data.runs.filter((r) => r.flowId !== id),
  };
}
export function publish(flow: Flow, plan: Plan): Flow {
  const error = validate(plan, true);
  if (error) throw Error(error);
  return {
    ...flow,
    draft: plan,
    versions: [
      ...flow.versions,
      { at: Date.now(), plan: structuredClone(plan) },
    ],
  };
}

// A publishable path must have a compatible predecessor on every incoming
// branch. Routing never falls back to a different machine for a resumed step.
function invalidPath(plan: Plan): PlanIssue | undefined {
  const prior = new Map<string, Set<string>>();
  const sessions = new Map<string, Set<string>>();
  prior.set(plan.steps[0].id, new Set([""]));
  for (const s of plan.steps) {
    let hosts = prior.get(s.id) ?? new Set<string>();
    const known = new Set(sessions.get(s.id));
    if (executable(s)) {
      const candidates = s.targets.filter(
        (b) => s.placement !== "inherit" || b.machine === plan.machine,
      );
      if (s.placement === "upstream") {
        if (
          [...hosts].some((host) => !candidates.some((b) => b.machine === host))
        )
          return { code: "bindRequired", step: s, reason: "missingHost" };
      } else hosts = new Set(candidates.map((b) => b.machine));
      if (
        s.resume &&
        (s.kind !== "agent" ||
          candidates.some(
            (b) => !("member" in b) || b.native || !known.has(bindingKey(b)),
          ))
      )
        return { code: "bindRequired", step: s, reason: "missingSession" };
      if (s.kind === "agent" && candidates.length === 1)
        known.add(bindingKey(candidates[0]));
    }
    for (const dst of [
      nextStep(plan, s),
      s.kind === "condition" ? nextStep(plan, s, false) : undefined,
    ]) {
      if (!dst) continue;
      const common = sessions.get(dst.id);
      sessions.set(
        dst.id,
        common ? new Set([...known].filter((k) => common.has(k))) : known,
      );
      prior.set(dst.id, new Set([...(prior.get(dst.id) ?? []), ...hosts]));
    }
  }
}
