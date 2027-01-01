import { repairPlan } from "../../../src/features/loop-agent/repair";
import { I18nextProvider } from "react-i18next";
import { Workbench } from "../../../src/features/workflows/Workbench";
import type { WorkflowPort } from "../../../src/features/workflows/ports";
import {
  emptyBook,
  type Binding,
  type Snapshot,
} from "../../../src/features/workflows/engine";
import { translations } from "./automationPreview";

// The only substitute in this view is the port. No Tauri commands or live machines.
const machines = [
  { id: "local", name: "Mac Studio", online: true },
  { id: "remote:win", name: "Windows-01", online: true },
  { id: "remote:linux", name: "Linux-01", online: true },
  { id: "remote:lab", name: "MacBook", online: false },
];
const targets: Binding[] = machines.flatMap((m, i): Binding[] => [
  {
    machine: m.id,
    host: m.name,
    member: "m" + i,
    project: "sample",
    projectName: "demo-api",
    path: "demo-api",
    tool: i === 1 ? "Claude Code" : "Codex",
    native: false,
    name: ["Coco", "Finn", "Luna", "Leo"][i],
  },
  {
    machine: m.id,
    host: m.name,
    task: "agent_hub:sample" + i,
    revision: 1,
    name: i ? "构建与测试" : "读取工单快照",
  },
]);
const draft = repairPlan((key) => translations.t("loopAgentRecipe." + key));
draft.steps[0].targets = [targets[1]];
draft.steps[2].targets = [targets[2], targets[4]];
draft.steps[3].targets = [targets[3], targets[5]];
draft.steps[4].targets = [targets[0]];
let state: Snapshot = {
  revision: 0,
  data: {
    ...emptyBook(),
    flows: [{ id: "demo", draft, versions: [{ at: Date.now(), plan: draft }] }],
  },
};
const port: WorkflowPort = {
  demo: true,
  async load() {
    return structuredClone(state);
  },
  async inventory() {
    return { machines, targets };
  },
  async save(revision, data) {
    if (state.revision !== revision) throw Error("WORKFLOW_CONFLICT");
    state = { revision: revision + 1, data: structuredClone(data) };
    return state.revision;
  },
  async prepare(run, handoff) {
    return {
      prompt: [run.plan.steps.find((s) => s.id === run.node)?.body, handoff]
        .filter(Boolean)
        .join("\n"),
      async send(revision) {
        const row = state.data.runs.find(
          (r) => r.id === run.id && r.request === run.request,
        );
        if (revision !== state.revision || row?.status !== "ready")
          throw Error("WORKFLOW_CONFLICT");
        row.status = "verify";
        state.revision++;
      },
    };
  },
  async evidence(run) {
    return "模拟回执 · " + run.binding?.host + " · " + run.request;
  },
};
export function Studio() {
  return (
    <I18nextProvider i18n={translations}>
      <Workbench port={port} exit={() => (location.hash = "workflows")} />
    </I18nextProvider>
  );
}
