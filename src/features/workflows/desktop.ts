import i18n from "i18next";
import { remoteCliSelection } from "../../lib/remoteCliSelection";
import { DEFAULT_HERDR_SESSION, listMachines, herdrEnabled } from "@app/herdr";
import { loadWorkflowMembers } from "@app/agent-team";
import type { RemoteRegistry } from "../../components/RemoteCliPicker";
import {
  getSettings,
  getAutomationOverview,
  workflowApi,
  remoteAutomation,
} from "../../lib/tauri";
import { getErrorMessage } from "../../lib/error";
import {
  emptyBook,
  priorMember,
  type AutomationTarget,
  type Machine,
} from "./engine";
import type { WorkflowPort } from "./ports";

type RemoteTask = {
  id: string;
  name: string;
  can_run: boolean;
  revision: number | null;
};
async function remoteTargets(machine: Machine): Promise<AutomationTarget[]> {
  const call = <T>(kind: string, binding?: string) =>
    remoteAutomation<T>(DEFAULT_HERDR_SESSION, machine.id, { kind }, binding);
  const inventory = await call<RemoteRegistry>("capabilities");
  const pinned = await getSettings("remote_automation_cli:" + inventory.scope);
  const chosen = remoteCliSelection(inventory, pinned);
  if (!chosen?.operations.includes("run")) throw Error("CLI_BINDING_REQUIRED");
  const report = await call<{ tasks: RemoteTask[] }>("list", chosen.binding);
  return report.tasks.flatMap((t) =>
    t.can_run && t.revision !== null
      ? [
          {
            machine: machine.id,
            host: machine.name,
            name: t.name,
            task: t.id,
            revision: t.revision,
            provider: chosen.binding,
          },
        ]
      : [],
  );
}

export const desktop: WorkflowPort = {
  async load() {
    const snapshot = await workflowApi.read();
    if (!snapshot) return { revision: 0, data: emptyBook() };
    if (
      snapshot.data.schema !== 1 ||
      !Array.isArray(snapshot.data.runs) ||
      !Array.isArray(snapshot.data.flows)
    )
      throw Error("INVALID_WORKFLOWS");
    return snapshot;
  },
  save: workflowApi.save,
  async inventory(remote) {
    const warnings: string[] = [];
    const warn = (cause: unknown) => {
      warnings.push(getErrorMessage(cause, "Unavailable"));
      return [];
    };
    const [overview, members, peers] = await Promise.all([
      getAutomationOverview().catch((e) => {
        warn(e);
        return undefined;
      }),
      loadWorkflowMembers()
        .then((m) => m?.list() ?? [])
        .catch(warn),
      herdrEnabled ? listMachines(DEFAULT_HERDR_SESSION).catch(warn) : [],
    ]);
    const host = overview?.local_device_name || "localhost";
    const machines: Machine[] = [
      { id: "local", name: host, online: true },
      ...peers
        .filter((p) => !p.temporary)
        .map((p) => ({
          id: "remote:" + p.id,
          name: p.name,
          session: p.session,
          online: p.state === "connected",
        })),
    ];
    const local =
      overview?.tasks.flatMap((t) =>
        t.origin === "agent_hub" &&
        t.revision !== null &&
        !t.is_builtin &&
        !t.needs_assignment &&
        !t.pending_project &&
        !t.requires_admin &&
        t.can_run &&
        t.status !== "running" &&
        t.status !== "read_only"
          ? [
              {
                machine: "local",
                host,
                name: t.name,
                task: t.id,
                revision: t.revision,
              },
            ]
          : [],
      ) ?? [];
    const tasks: AutomationTarget[] = [];
    for (const peer of machines.filter(
      (m) => m.online && m.id !== "local" && remote?.includes(m.id),
    )) {
      tasks.push(...(await remoteTargets(peer).catch(warn)));
    }
    return {
      machines,
      targets: [
        ...members.filter((b) =>
          machines.some(
            (m) =>
              m.id === b.machine && (m.session ?? null) === (b.session ?? null),
          ),
        ),
        ...local,
        ...tasks,
      ],
      warnings,
    };
  },
  async prepare(run, handoff) {
    const step = run.plan.steps.find((s) => s.id === run.node);
    const b = run.binding;
    if (!run.live || !b || run.status !== "ready" || !step)
      throw Error("notAllowed");
    const claim = (revision: number) =>
      workflowApi.dispatch(revision, run.request);
    if ("task" in b)
      return {
        send: async (revision) => {
          await claim(revision);
        },
      };
    const adapter = await loadWorkflowMembers();
    if (!adapter) throw Error("notAllowed");
    const previous = step.resume ? priorMember(run, b) : undefined;
    if (step.resume && !previous) throw Error("notAllowed");
    const prepared = await adapter.prepare(
      b,
      [step.body, handoff?.trim()].filter(Boolean).join("\n\n"),
      run.request,
      previous?.request,
      step.resume && !run.events.length
        ? run.recovery?.failedRequests
        : undefined,
    );
    return {
      prompt: prepared.prompt,
      send: async (revision) => {
        if ((await claim(revision)) != null)
          throw Error("WORKFLOW_PLAN_CHANGED");
        await prepared.send();
      },
    };
  },
  async evidence(run) {
    if (!run.binding || !run.live) throw Error("notAllowed");
    if ("member" in run.binding) {
      const adapter = await loadWorkflowMembers();
      if (!adapter) throw Error("notAllowed");
      return adapter.evidence(run.request);
    }
    const data = await workflowApi.evidence(run.binding);
    return [
      ...(data.revision == null || data.revision === run.binding.revision
        ? []
        : [
            i18n.t("workflows.taskRevised", {
              from: run.binding.revision,
              to: data.revision,
            }),
          ]),
      [data.status, data.last_run, data.last_result]
        .filter(Boolean)
        .join(" · "),
      ...data.history
        .filter((row) => !run.baseline?.ids.includes(row.id))
        .map((row) =>
          [row.id, row.started_at, row.status, row.agent_activity]
            .filter(Boolean)
            .join(" · "),
        ),
    ].join("\n");
  },
};
