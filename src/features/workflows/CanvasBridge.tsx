import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import { listenWorkspaceEvent } from "../../lib/workspaceWindow";
import { workflowApi } from "../../lib/tauri";
import { canvasData, canvasFormat, readCanvasPlan } from "./canvas";
import { newPlan, parsePlan, portable, targetLabel } from "./definitions";
import {
  hasPendingRun,
  nextStep,
  validate,
  type Flow,
  type Inventory,
  type Plan,
  type Snapshot,
} from "./engine";

interface Props {
  snapshot: Snapshot;
  flow?: Flow;
  templates?: Plan[];
  inventory: Inventory;
  selected?: string;
  scale: number;
  busy: boolean;
  dirty: boolean;
  members: boolean;
  select: (id: string) => void;
  zoom: (scale: number) => void;
  pick: (id: string) => void;
  refresh: (id?: string) => void;
  apply: (plan: Plan, create: boolean) => void;
  save: (publish: boolean) => void;
  discard: () => void;
  reload: () => void;
  launch: (live: boolean, version?: number) => void;
}
type Proposal = {
  base: string;
  action: string;
  plan?: Plan;
  create?: boolean;
  version?: number;
};
type Request = { id: string; command: Record<string, unknown> };

export function CanvasBridge(props: Props) {
  const {
    snapshot,
    flow,
    inventory,
    selected,
    scale,
    dirty,
    busy,
    members,
    templates = [],
  } = props;
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const [pending, show] = useState<Proposal>();
  const base = useRef("");
  const reserved = useRef(false);
  useLayoutEffect(() => {
    base.current = crypto.randomUUID();
  }, [flow, inventory, selected, scale, snapshot, dirty, members]);
  const read = useEffectEvent((cmd: Request["command"]) => {
    const draft = flow?.draft;
    if (cmd.action === "context")
      return {
        base: base.current,
        revision: snapshot.revision,
        dirty,
        pending: reserved.current,
        busy,
        workflow: flow?.id,
        selected,
        zoom: Math.round(scale * 100),
        members,
        workflows: snapshot.data.flows.map((f) => ({
          id: f.id,
          name: f.draft.name,
        })),
        versions: flow?.versions.map((v, i) => ({
          version: i + 1,
          name: v.plan.name,
          at: v.at,
        })),
        templates: templates.map((p, i) => ({ template: i + 1, name: p.name })),
        ...canvasData(inventory, draft),
        format: canvasFormat,
      };
    if (cmd.action === "export" && draft) return JSON.parse(portable(draft));
    if (cmd.base !== base.current) throw Error("WORKFLOW_CANVAS_CHANGED");
    if (
      cmd.action === "version" &&
      typeof cmd.version === "number" &&
      flow?.versions[cmd.version - 1]
    ) {
      return canvasData(inventory, flow.versions[cmd.version - 1].plan);
    }
    if (busy || reserved.current) throw Error("WORKFLOW_CANVAS_BUSY");
    const stage = (
      action: string,
      plan?: Plan,
      create = false,
      version?: number,
    ) => {
      if (create && dirty) throw Error("WORKFLOW_UNSAVED");
      reserved.current = true;
      show({ base: base.current, action, plan, create, version });
      return { status: "pending_confirmation", action };
    };
    if (cmd.action === "edit" || cmd.action === "validate") {
      const create = cmd.new === true || !flow;
      const plan = readCanvasPlan(
        cmd.plan,
        inventory,
        members,
        create ? undefined : draft,
      );
      if (cmd.action === "validate")
        return { valid: true, publishError: validate(plan, true) || null };
      return stage(create ? "new" : "applyDraft", plan, create);
    }
    if (cmd.action === "reload") {
      if (dirty) throw Error("WORKFLOW_UNSAVED");
      base.current = crypto.randomUUID();
      props.reload();
      return { status: "requested" };
    }
    if (
      cmd.action === "start" &&
      flow &&
      typeof cmd.version === "number" &&
      flow.versions[cmd.version - 1]
    ) {
      if (dirty) throw Error("WORKFLOW_UNSAVED");
      if (hasPendingRun(snapshot.data.runs, flow.id)) throw Error("pendingRun");
      return stage("start", undefined, false, cmd.version);
    }
    if (cmd.action === "import")
      return stage("import", parsePlan(JSON.stringify(cmd.plan)), true);
    if (cmd.action === "new") {
      const plan =
        cmd.template == null
          ? newPlan(t)
          : typeof cmd.template === "number" && templates[cmd.template - 1];
      if (!plan) throw Error("INVALID_TEMPLATE");
      return stage("new", structuredClone(plan), true);
    }
    if (
      cmd.action === "open" &&
      typeof cmd.id === "string" &&
      snapshot.data.flows.some((f) => f.id === cmd.id)
    ) {
      if (dirty) throw Error("WORKFLOW_UNSAVED");
      props.pick(cmd.id);
    } else if (
      cmd.action === "refresh" &&
      (cmd.machine == null ||
        (typeof cmd.machine === "string" &&
          inventory.machines.some((m) => m.id === cmd.machine && m.online)))
    ) {
      base.current = crypto.randomUUID();
      props.refresh(cmd.machine ?? undefined);
      return { status: "requested" };
    } else if (!draft) throw Error("NO_WORKFLOW");
    else if (
      cmd.action === "zoom" &&
      typeof cmd.percent === "number" &&
      Number.isInteger(cmd.percent) &&
      cmd.percent >= 55 &&
      cmd.percent <= 160
    )
      props.zoom(cmd.percent / 100);
    else if (
      cmd.action === "select" &&
      typeof cmd.id === "string" &&
      draft.steps.some((s) => s.id === cmd.id)
    )
      props.select(cmd.id);
    else if (
      cmd.action === "restore" &&
      typeof cmd.version === "number" &&
      !dirty &&
      flow.versions[cmd.version - 1]
    ) {
      return stage(
        "restore",
        structuredClone(flow.versions[cmd.version - 1].plan),
      );
    } else if (cmd.action === "publish" || cmd.action === "simulate") {
      const error = validate(draft, cmd.action === "publish");
      if (error) throw Error(error);
      return stage(cmd.action);
    } else if (dirty && (cmd.action === "discard" || cmd.action === "save"))
      return stage(cmd.action);
    else throw Error("INVALID_CANVAS_ACTION");
    base.current = crypto.randomUUID();
    return { status: "requested" };
  });
  useEffect(() => {
    let active = true;
    const listener = listenWorkspaceEvent<Request>(
      "workflow-canvas",
      ({ payload }) => {
        if (!active) return;
        let result: unknown = null;
        let error: string | undefined;
        try {
          result = read(payload.command);
        } catch (e) {
          error = e instanceof Error ? e.message : "INVALID_CANVAS_ACTION";
        }
        void workflowApi.reply(payload.id, result, error).catch(() => {
          /* Caller expired. No automatic retry. */
        });
      },
    );
    return () => {
      active = false;
      void listener.then((stop) => stop());
    };
  }, []);
  if (!pending) return null;
  const close = () => {
    reserved.current = false;
    show(undefined);
  };
  function confirm(p: Proposal) {
    if (p.base !== base.current || busy) {
      close();
      return;
    }
    close();
    base.current = crypto.randomUUID();
    if (p.plan) props.apply(p.plan, !!p.create);
    else if (p.action === "discard") props.discard();
    else if (p.action === "simulate") props.launch(false);
    else if (p.action === "start") props.launch(true, p.version);
    else props.save(p.action === "publish");
  }
  return (
    <AppDialog title={t("review")} onClose={close} className="max-w-2xl">
      <p className="mb-3 break-words text-sm">
        {t(pending.action)} · {flow?.draft.name ?? t("new")}
      </p>
      {pending.plan ? (
        <>
          <p className="mb-3 text-xs text-muted">{t("reviewHint")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {!pending.create && flow && (
              <Summary title={t("draft")} plan={flow.draft} />
            )}
            <Summary title={t("proposal")} plan={pending.plan} />
          </div>
        </>
      ) : (
        flow &&
        (pending.version ? (
          <Summary
            title={"v" + pending.version}
            plan={flow.versions[pending.version - 1].plan}
          />
        ) : (
          <Summary title={t("draft")} plan={flow.draft} />
        ))
      )}
      <div className="sticky bottom-0 mt-4 flex justify-end gap-2 bg-surface py-2">
        <button className="app-button-ghost" data-initial-focus onClick={close}>
          {t("cancel")}
        </button>
        <button
          className="app-button-primary"
          disabled={busy}
          onClick={() => confirm(pending)}
        >
          {t(pending.plan ? "applyDraft" : pending.action)}
        </button>
      </div>
    </AppDialog>
  );
}

function Summary({ title, plan }: { title: string; plan: Plan }) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  return (
    <section className="min-w-0 break-words text-xs">
      <strong>
        {title} · {plan.name}
      </strong>
      <div>
        {t("defaultHost")} · {plan.machine}
      </div>
      {plan.steps.map((s, i) => {
        const edge = (yes: boolean) => {
          const target = nextStep(plan, s, yes);
          return target ? plan.steps.indexOf(target) + 1 : "—";
        };
        return (
          <div
            key={s.id}
            className="mt-2 rounded-md border border-border-subtle p-2"
          >
            <strong>
              {i + 1}. {s.name} · {t(s.kind)}
            </strong>
            <p className="whitespace-pre-wrap">{s.body}</p>
            {(s.kind === "task" || s.kind === "agent") && (
              <p>
                {t(s.placement)} ·{" "}
                {s.targets.map((b) => targetLabel(b, t)).join(", ") ||
                  t("unbound")}{" "}
                {s.resume && t("resume")}
              </p>
            )}
            {s.kind !== "output" && (
              <p>
                {t(s.kind === "condition" ? "ifYes" : "then")} {edge(true)}{" "}
                {s.kind === "condition" && t("ifNo") + " " + edge(false)}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
