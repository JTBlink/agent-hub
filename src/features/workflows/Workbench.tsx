import { CanvasBridge } from "./CanvasBridge";
import { useWorkflowAgent } from "./useWorkflowAgent";
import { Versions } from "./Versions";
import { createPortal } from "react-dom";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { fitBook } from "./capacity";
import { Records } from "./Records";
import { useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Boxes,
  ChevronRight,
  ClipboardCheck,
  Download,
  History,
  Layers3,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Upload,
  Workflow,
  PanelLeft,
} from "lucide-react";
import { getErrorMessage } from "../../lib/error";
import {
  advance,
  emptyBook,
  hasPendingRun,
  publish,
  record,
  start,
  validate,
  type Book,
  type Flow,
  type Inventory,
  type Plan,
  type Snapshot,
} from "./engine";
import { newPlan, parsePlan, portable } from "./definitions";
import { Editor } from "./Editor";
import { RunView } from "./RunView";
import type { WorkflowPort } from "./ports";
import "./workflows.css";

const pages = {
  studio: Workflow,
  runs: History,
  approvals: ClipboardCheck,
  machines: Monitor,
};
type Page = keyof typeof pages;
interface Props {
  port: WorkflowPort;
  membersEnabled?: boolean;
  templates?: Plan[];
  visit?: (url: string) => void;
  exit?: () => void;
}
export function Workbench({
  port,
  visit,
  exit,
  templates,
  membersEnabled = true,
}: Props) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const [page, go] = useState<Page>("studio");
  const [drawer, toggle] = useState(false);
  const [snapshot, set] = useState<Snapshot>();
  const [inventory, show] = useState<Inventory>({ machines: [], targets: [] });
  const [warnings, warn] = useState<string[]>([]);
  const [message, report] = useState("");
  const [busy, wait] = useState(false);
  const [id, pick] = useState("");
  const [editing, edit] = useState<Flow>();
  const [versionTab, versions] = useState(false);
  const [runId, focus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const data = snapshot?.data ?? emptyBook();
  const saved = data.flows.find((f) => f.id === id) ?? data.flows[0];
  const current = editing ?? saved;
  const run = data.runs.find((r) => r.id === runId);
  const approvals = data.runs.filter((r) => r.status === "approval");
  const list = page === "approvals" ? approvals : data.runs;
  const touched = !!editing;
  const [chosen, choose] = useState("");
  const [scale, zoom] = useState(1);
  const selected =
    current?.draft.steps.find((s) => s.id === chosen) ??
    current?.draft.steps[0];
  const designer = useWorkflowAgent(
    versionTab ? "versions" : page,
    current,
    selected,
    touched,
    snapshot?.revision,
    run,
  );
  function chooseFlow(id: string) {
    pick(id);
    navigate("studio");
    choose("");
    zoom(1);
  }
  const issue = current && validate(current.draft, false);
  function error(cause: unknown) {
    const code = getErrorMessage(cause, t("invalid"));
    return t(code, { defaultValue: code });
  }
  useEffect(() => {
    let active = true;
    Promise.all([port.load(), port.inventory()])
      .then(([snap, items]) => {
        if (active) {
          set(snap);
          show(items);
          warn(items.warnings ?? []);
        }
      })
      .catch((e) => {
        if (active) report(getErrorMessage(e, t("unavailable")));
      });
    return () => {
      active = false;
    };
  }, [port, t]);
  async function perform(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    wait(true);
    report("");
    try {
      await action();
    } catch (e) {
      report(error(e));
    } finally {
      locked.current = false;
      wait(false);
    }
  }
  async function refresh(machine?: string | string[]) {
    const requested = Array.isArray(machine)
      ? machine
      : machine
        ? [machine]
        : [];
    const items = await port.inventory(requested);
    const keep = inventory.targets.filter(
      (b) =>
        "task" in b &&
        b.machine !== "local" &&
        !requested.includes(b.machine) &&
        items.machines.some((m) => m.id === b.machine && m.online),
    );
    const next = { ...items, targets: [...items.targets, ...keep] };
    show(next);
    warn(items.warnings ?? []);
    return next;
  }
  async function commit(next: Book) {
    if (!snapshot) throw Error("invalid");
    const data = fitBook(next);
    try {
      const revision = await port.save(snapshot.revision, data);
      set({ revision, data });
    } catch (e) {
      if (getErrorMessage(e, "") === "WORKFLOW_CONFLICT") {
        const fresh = await port.load();
        set(fresh);
        if (editing)
          edit({ ...editing, id: crypto.randomUUID(), versions: [] });
      }
      throw e;
    }
  }
  function navigate(to: Page) {
    go(to);
    versions(false);
    focus("");
    toggle(false);
  }
  function open(plan: Plan) {
    if (touched) return;
    choose("");
    zoom(1);
    edit({ id: crypto.randomUUID(), draft: plan, versions: [] });
    navigate("studio");
  }
  function updated(release = false) {
    const flow = release ? publish(current, current.draft) : current;
    return {
      ...data,
      flows: data.flows.some((f) => f.id === flow.id)
        ? data.flows.map((f) => (f.id === flow.id ? flow : f))
        : [flow, ...data.flows],
    };
  }
  function save(release = false) {
    void perform(async () => {
      if (!current.draft.name.trim()) throw Error("invalid");
      await commit(updated(release));
      pick(current.id);
      edit(undefined);
      if (release) versions(true);
    });
  }
  function launch(live: boolean, version?: number) {
    void perform(async () => {
      const next = data;
      const row = start(current, live, inventory, next.runs, version);
      await commit(record(next, row));
      navigate("runs");
      focus(row.id);
    });
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([portable(current.draft)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = current.draft.name + ".workflow.json";
    a.click();
    URL.revokeObjectURL(url);
  }
  function inspect(machine?: string) {
    void perform(async () => {
      await refresh(machine);
    });
  }
  const act = (to: Page) => {
    if (!touched || to === "studio" || page !== "studio") navigate(to);
  };
  const btn = (
    key: string,
    icon: React.ReactNode,
    fn: () => void,
    disabled = false,
    primary = false,
  ) => (
    <button
      type="button"
      className={primary ? "app-button-primary" : "app-button-secondary"}
      onClick={fn}
      disabled={disabled}
      title={t(key)}
    >
      {icon}
      {t(key)}
    </button>
  );
  const reload = () =>
    void perform(async () => {
      set(await port.load());
      await refresh();
    });
  const sidebar = useContext(SidebarVisibilityContext);
  const navigation = (
    <nav className="wf-nav" data-open={drawer}>
      {!sidebar && (
        <header>
          <Workflow size={17} />
          <strong className="wf-fill">{t("title")}</strong>
          {exit && (
            <button className="app-button-ghost" onClick={exit}>
              {t("exit")}
            </button>
          )}
        </header>
      )}
      <div className="wf-actions">
        <button
          className="app-button-ghost"
          title={t("reload")}
          disabled={touched}
          onClick={reload}
        >
          <RefreshCw size={14} />
        </button>
        {btn(
          "new",
          <Plus size={15} />,
          () => open(newPlan(t)),
          !snapshot || touched,
          true,
        )}
        <button
          className="app-button-secondary"
          title={t("import")}
          disabled={!snapshot || touched}
          onClick={() => file.current?.click()}
        >
          <Upload size={15} />
        </button>
        <input
          ref={file}
          hidden
          type="file"
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f)
              void perform(async () => {
                if (f.size > 512 * 1024) throw Error("invalid");
                open(parsePlan(await f.text()));
              });
          }}
        />
      </div>
      {(Object.keys(pages) as Page[]).map((key) => {
        const Icon = pages[key];
        return (
          <button
            key={key}
            className="wf-item"
            aria-current={page === key ? "page" : undefined}
            disabled={touched && key !== "studio" && page === "studio"}
            onClick={() => act(key)}
          >
            <Icon size={16} />
            {t(key)}
            {key === "approvals" && !!approvals.length && (
              <b>{approvals.length}</b>
            )}
          </button>
        );
      })}
      {templates?.length ? (
        <>
          <small>{t("templates")}</small>
          {templates.map((temp) => (
            <button
              key={temp.name}
              className="wf-item"
              disabled={touched || !snapshot}
              onClick={() => open(structuredClone(temp))}
            >
              <Layers3 size={15} />
              <span className="wf-fill">{temp.name}</span>
            </button>
          ))}
        </>
      ) : null}
      <small>{t("mine")}</small>
      {data.flows.map((f) => (
        <button
          key={f.id}
          disabled={touched}
          className="wf-item"
          aria-current={
            page === "studio" && current?.id === f.id ? "page" : undefined
          }
          onClick={() => chooseFlow(f.id)}
        >
          <Boxes size={15} />
          <span className="wf-fill">{f.draft.name}</span>
          <small>
            {f.versions.length ? "v" + f.versions.length : t("draft")}
          </small>
        </button>
      ))}
      <div className="wf-fill" />
      {visit && (
        <button
          className="wf-item"
          disabled={touched}
          onClick={() => visit("/automation")}
        >
          <Layers3 size={15} />
          {t("automation")}
          <ChevronRight size={14} />
        </button>
      )}
      <small>{t(port.demo ? "demoHint" : "localHint")}</small>
    </nav>
  );
  return (
    <fieldset className="wf-shell" disabled={busy} aria-busy={busy}>
      {!sidebar && (
        <div className="wf-mobile">
          <button className="app-button-ghost" onClick={() => toggle(!drawer)}>
            <PanelLeft size={16} />
            {t("title")}
          </button>
          <span>{current?.draft.name}</span>
        </div>
      )}
      <div className="wf-body">
        {sidebar
          ? sidebar.routeSidebarContainer &&
            createPortal(
              <fieldset className="wf-shell wf-docked" disabled={busy}>
                {navigation}
              </fieldset>,
              sidebar.routeSidebarContainer,
            )
          : navigation}
        <div className="wf-work">
          {snapshot && page === "studio" && !versionTab && !port.demo && (
            <CanvasBridge
              snapshot={snapshot}
              flow={current}
              templates={templates}
              inventory={inventory}
              selected={selected?.id}
              scale={scale}
              busy={busy}
              dirty={touched}
              members={membersEnabled}
              select={choose}
              zoom={zoom}
              pick={chooseFlow}
              refresh={inspect}
              apply={(draft, create) =>
                create ? open(draft) : edit({ ...current, draft })
              }
              save={save}
              discard={() => edit(undefined)}
              reload={reload}
              launch={launch}
            />
          )}
          {touched && page !== "studio" && (
            <button
              className="app-button-secondary"
              onClick={() => navigate("studio")}
            >
              {t("dirty")} · {t("studio")}
            </button>
          )}
          {message && (
            <div role="alert" className="wf-warning">
              {message}
            </div>
          )}
          {warnings.map((m, i) => (
            <div key={i} className="wf-warning">
              {error(m)}
            </div>
          ))}
          {!snapshot ? (
            <div className="wf-empty">{!message && t("loading")}</div>
          ) : run ? (
            <RunView
              key={run.request + run.status + run.events.length}
              run={run}
              port={port}
              busy={busy}
              visit={visit}
              back={() => navigate(page)}
              commit={(choice, note) =>
                void perform(async () => {
                  const targets =
                    choice === "refresh"
                      ? await refresh(
                          run.plan.steps
                            .find((s) => s.id === run.node)
                            ?.targets.filter((b) => "task" in b)
                            .map((b) => b.machine),
                        )
                      : inventory;
                  await commit(
                    record(
                      data,
                      advance(run, choice, note, targets, data.runs),
                    ),
                  );
                })
              }
              send={(prepared) =>
                void perform(async () => {
                  try {
                    await prepared.send(snapshot.revision);
                  } finally {
                    set(await port.load());
                  }
                })
              }
            />
          ) : page !== "studio" ? (
            <Records
              page={page}
              inventory={inventory}
              refresh={inspect}
              btn={btn}
              list={list}
              focus={focus}
            />
          ) : !current ? (
            <div className="wf-empty">
              <Workflow size={36} />
              <h2>{t("intro")}</h2>
              <p>{t("introHint")}</p>
              {designer}
              {btn(
                "new",
                <Plus size={15} />,
                () => open(newPlan(t)),
                false,
                true,
              )}
            </div>
          ) : (
            <>
              <header className="wf-bar">
                <div className="wf-fill">
                  <strong>{current.draft.name}</strong>
                  <small>
                    {t(touched ? "dirty" : "draft")} ·{" "}
                    {t(port.demo ? "previewOnly" : "coordinator")}
                  </small>
                </div>
                {!versionTab && designer}
                <button
                  className="app-button-ghost"
                  disabled={touched}
                  onClick={() => versions(!versionTab)}
                >
                  <Layers3 size={15} />
                  {t(versionTab ? "studio" : "versions")}{" "}
                  {current.versions.length || ""}
                </button>
                {!versionTab && (
                  <>
                    <button
                      className="app-button-ghost"
                      title={t("export")}
                      disabled={!!issue}
                      onClick={download}
                    >
                      <Download size={15} />
                    </button>
                    {touched && (
                      <button
                        className="app-button-ghost"
                        onClick={() => edit(undefined)}
                      >
                        {t("discard")}
                      </button>
                    )}
                    {btn("save", <Save size={14} />, () => save(), !touched)}
                    {btn(
                      "simulate",
                      <Play size={14} />,
                      () => launch(false),
                      !!issue,
                    )}
                    {btn(
                      "publish",
                      <Send size={14} />,
                      () => save(true),
                      !!issue,
                      true,
                    )}
                  </>
                )}
              </header>
              {versionTab ? (
                <Versions
                  current={current}
                  btn={btn}
                  restore={(plan) => {
                    edit({ ...current, draft: structuredClone(plan) });
                    versions(false);
                  }}
                  demo={port.demo}
                  launch={(version) => launch(true, version)}
                  pending={hasPendingRun(data.runs, current.id)}
                />
              ) : (
                <>
                  {issue && <div className="wf-warning">{t(issue)}</div>}
                  <Editor
                    membersEnabled={membersEnabled}
                    key={current.id}
                    plan={current.draft}
                    change={(draft) => edit({ ...current, draft })}
                    inventory={inventory}
                    selected={selected?.id}
                    pick={choose}
                    scale={scale}
                    zoom={zoom}
                    inspect={inspect}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </fieldset>
  );
}
