import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  CalendarClock,
  ChevronRight,
  ClipboardCheck,
  Play,
  RefreshCw,
  Settings2,
} from "lucide-react";
import {
  getAutomationOverview,
  getAutomationHistory,
  getSettings,
  runAutomation,
  type AutomationTask,
} from "../../lib/tauri";
import { automationLastResult, automationSchedule } from "../../lib/automation";
import { getErrorMessage } from "../../lib/error";
import {
  groupedTasks,
  groupSetting,
  readGroups,
} from "../../lib/automationGroups";
import { leaderId, type Book, type Run, type RunState } from "./model";
import { Page, MemberLine, Check } from "./parts";
import { useText } from "./text";
import { workspace } from "./store";
import { updateRun } from "./dispatch";
import { ExecutionEvidence } from "./RunPage";

export function RunRows({
  runs,
  open,
}: {
  runs: Run[];
  open: (id: string) => void;
}) {
  const t = useText();
  return runs.length ? (
    <div className="at-list">
      {runs.map((r) => (
        <button className="at-row" key={r.id} onClick={() => open(r.id)}>
          <ClipboardCheck size={16} />
          <span className="at-fill">
            {r.title}
            <small>
              {r.source && r.source.roomName + " · "}
              {new Date(r.at).toLocaleString()}
            </small>
          </span>
          <small
            className={
              r.state === "archived"
                ? "at-good"
                : r.state === "unknown" || r.state === "failed"
                  ? "at-warn"
                  : ""
            }
          >
            {t(r.state === "pending" ? "unknown" : r.state)}
          </small>
          <ChevronRight size={14} />
        </button>
      ))}
    </div>
  ) : (
    <p>{t("noRuns")}</p>
  );
}
export function Squad({
  book,
  back,
  settings,
  open,
  assign,
  profile,
}: {
  book: Book;
  back: () => void;
  settings: () => void;
  open: (id: string) => void;
  assign: () => void;
  profile: (id: string) => void;
}) {
  const t = useText(),
    nav = useNavigate(),
    { i18n, t: translate } = useTranslation();
  const [catalog, loaded] = useState<AutomationTask[]>([]);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [draft, change] = useState<string[]>();
  const [tracking, track] = useState<AutomationTask>();
  const [selected, pick] = useState<AutomationTask>();
  const [error, report] = useState("");
  const [pending, wait] = useState(true);
  const [revision, reload] = useState(0);
  const [filter, pickState] = useState("activeOnly");
  useEffect(() => {
    let live = true;
    Promise.all([
      getAutomationOverview(i18n.language),
      getSettings(groupSetting),
    ])
      .then(([data, saved]) => {
        if (!live) return;
        const { rows } = groupedTasks(data.tasks, readGroups(saved));
        setDefaults(
          rows.filter((row) => row.group === "worker").map((row) => row.id),
        );
        loaded(data.tasks.filter((row) => row.origin === "agent_hub"));
        if (data.issues.length)
          report(data.issues.map((issue) => issue.message).join(" · "));
      })
      .catch((e) => {
        if (live) report(getErrorMessage(e, t("failed")));
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [i18n.language, revision, t]);
  const linked = book.linkedTasks ?? defaults;
  const tasks = catalog.filter((row) => linked.includes(row.id));
  const leader = book.people.find((m) => m.id === leaderId)!;
  async function start(task: AutomationTask) {
    if (pending) return;
    wait(true);
    report("");
    try {
      const [latest, history] = await Promise.all([
        getAutomationOverview(i18n.language),
        getAutomationHistory(task.id),
      ]);
      const check = latest.tasks.find((r) => r.id === task.id);
      if (
        !check?.can_run ||
        check.needs_assignment ||
        check.requires_admin ||
        check.revision !== task.revision ||
        check.name !== task.name ||
        check.status === "running" ||
        check.origin !== "agent_hub"
      )
        throw new Error(t("changed"));
      const run: Run = {
        id: crypto.randomUUID(),
        title: task.name,
        taskId: task.id,
        projectId: "",
        state: "pending",
        at: Date.now(),
        notes: [],
        previousRuns: history.runs.map((r) => r.id),
      };
      await workspace.change((b) => ({ ...b, runs: [run, ...b.runs] }));
      let status: RunState = "sent",
        notes: string[] = [];
      try {
        await workspace.perform(() => runAutomation(task.id));
      } catch (e) {
        status = "unknown";
        notes = [getErrorMessage(e, t("unknown"))];
      }
      await workspace.change((b) =>
        updateRun(b, run.id, { state: status, notes }),
      );
      open(run.id);
    } catch (e) {
      report(getErrorMessage(e, t("failed")));
    } finally {
      wait(false);
    }
  }
  if (draft)
    return (
      <Page title={t("linkPlans")} back={() => change(undefined)}>
        <p>{t("linkHint")}</p>
        <div className="at-list">
          {catalog.map((task) => (
            <Check
              value={draft.includes(task.id)}
              key={task.id}
              onChange={(on) =>
                change(
                  on
                    ? [...draft, task.id]
                    : draft.filter((id) => id !== task.id),
                )
              }
            >
              {task.name}
            </Check>
          ))}
        </div>
        <div className="at-actions">
          <button
            className="app-button-secondary"
            onClick={() =>
              void workspace
                .change((b) => ({ ...b, linkedTasks: undefined }))
                .then(() => change(undefined))
                .catch(() => {})
            }
          >
            {t("followGroup")}
          </button>
          <button
            className="app-button-primary"
            onClick={() =>
              void workspace
                .change((b) => ({ ...b, linkedTasks: draft }))
                .then(() => change(undefined))
                .catch(() => {})
            }
          >
            {t("save")}
          </button>
        </div>
      </Page>
    );
  if (tracking)
    return (
      <Page title={tracking.name} back={() => track(undefined)}>
        <ExecutionEvidence
          book={book}
          taskId={tracking.id}
          title={tracking.name}
          open={open}
        />
      </Page>
    );
  if (selected)
    return (
      <Page title={t("runOnce")} back={() => pick(undefined)}>
        <h2>{selected.name}</h2>
        <p>{selected.project ?? selected.definition?.workdir}</p>
        <p>
          {automationSchedule(selected, translate)} ·{" "}
          {selected.definition?.execution_device?.name ?? t("local")}
        </p>
        <p>{t("runHint")}</p>
        <button
          className="at-link"
          onClick={() =>
            nav("/automation?task=" + encodeURIComponent(selected.id))
          }
        >
          {t("details")}
          <ArrowUpRight size={15} />
        </button>
        {error && <p role="alert">{error}</p>}
        <div className="at-actions">
          <button
            className="app-button-primary"
            disabled={pending || !!error}
            onClick={() => void start(selected)}
          >
            {t("confirmRun")}
          </button>
        </div>
      </Page>
    );
  const active = book.runs.filter((run) => run.state !== "archived");
  const states = [
    "allRuns",
    "activeOnly",
    "review",
    "returned",
    "archived",
  ] as const;
  const filtered = (key: string) =>
    book.runs.filter(
      (run) =>
        key === "allRuns" ||
        (key === "activeOnly" ? run.state !== "archived" : run.state === key),
    );
  return (
    <Page
      title={t("crossGroups")}
      back={back}
      action={
        <button className="app-button-secondary" onClick={settings}>
          <Settings2 size={15} />
          {t("teamSettings")}
        </button>
      }
    >
      <div className="at-line">
        <h2 className="at-fill">
          {t("team")} · {book.people.filter((m) => m.team).length}
        </h2>
        <button className="app-button-primary" onClick={assign}>
          {t("assign")}
        </button>
      </div>
      <div className="at-list">
        {book.people
          .filter((m) => m.team)
          .map((m) => (
            <button className="at-row" key={m.id} onClick={() => profile(m.id)}>
              <MemberLine person={m} />
              {leader.id === m.id && <small>{t("leader")}</small>}
              <ChevronRight size={14} />
            </button>
          ))}
      </div>
      <div className="at-line">
        <h2 className="at-fill">
          {t("plans")} · {tasks.length}
        </h2>
        <button className="at-link" onClick={() => nav("/automation")}>
          {t("manage")}
          <ArrowUpRight size={13} />
        </button>
        <button
          className="at-link"
          disabled={pending}
          onClick={() => change(linked)}
        >
          {t("linkPlans")}
        </button>
        <button
          className="app-button-ghost"
          title={t("refresh")}
          disabled={pending}
          onClick={() => {
            report("");
            wait(true);
            reload((v) => v + 1);
          }}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {pending && <small>{t("loading")}</small>}
      {!pending && !tasks.length && <p>{t("emptyPlans")}</p>}
      <div className="at-list">
        {tasks.map((task) => {
          const ongoing = active.find((r) => r.taskId === task.id);
          return (
            <div className="at-row" key={task.id}>
              <CalendarClock size={16} />
              <button
                className="at-fill"
                onClick={() =>
                  nav("/automation?task=" + encodeURIComponent(task.id))
                }
              >
                <strong>{task.name}</strong>
                <small>
                  {automationSchedule(task, translate)} ·{" "}
                  {task.needs_assignment ? t("unassigned") : t(task.status)}
                  {task.last_result &&
                    " · " + automationLastResult(task, translate)}
                </small>
              </button>
              <button className="at-link" onClick={() => track(task)}>
                {t("scheduled")}
              </button>
              {ongoing ? (
                <button className="at-link" onClick={() => open(ongoing.id)}>
                  {t("progress")}
                </button>
              ) : (
                <button
                  disabled={
                    pending ||
                    !task.can_run ||
                    task.needs_assignment ||
                    task.requires_admin ||
                    task.status === "running"
                  }
                  className="app-button-secondary"
                  onClick={() => {
                    report("");
                    pick(task);
                  }}
                >
                  <Play size={13} />
                  {t("runOnce")}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="at-line">
        <h2 className="at-fill">
          {t("runs")} · {filtered(filter).length}
        </h2>
      </div>
      <div className="at-line" role="group" aria-label={t("runs")}>
        {states.map((state) => (
          <button
            key={state}
            className="app-button-ghost rounded px-2 py-1 text-xs aria-pressed:bg-accent-bg aria-pressed:text-accent"
            aria-pressed={filter === state}
            onClick={() => pickState(state)}
          >
            {t(state)} · {filtered(state).length}
          </button>
        ))}
      </div>
      <RunRows runs={filtered(filter)} open={open} />
    </Page>
  );
}
