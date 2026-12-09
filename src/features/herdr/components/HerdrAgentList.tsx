import { Fragment } from "react";
import { Clock3, Layers, Send, FileText, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  HerdrPane,
  HerdrSnapshot,
  HerdrTarget,
  HerdrWorkspace,
} from "../api";
import {
  agentDetail,
  agentDisplayState,
  agentNeedsAttention,
  agentRuntimeState,
} from "../lib/herdrAgentPresentation";
import { cn } from "../../../utils";
import { AgentIcon } from "../../../components/AgentIcon";
import { useCurrentTime } from "../../../hooks/useCurrentTime";
import { sameHerdrPane } from "../../../integrations/herdr/contracts";
import { navigateHerdrList } from "./herdrListNavigation";
import { HerdrStatus } from "./HerdrStatus";
import type { HerdrDialogRequest } from "./HerdrAgentDialog";

const button =
  "app-button-ghost rounded p-1 focus-visible:ring-2 focus-visible:ring-accent";

const stateOrder: Record<ReturnType<typeof agentDisplayState>, number> = {
  permission: 0,
  question: 1,
  auth: 2,
  error: 3,
  attention: 4,
  blocked: 5,
  done: 6,
  working: 7,
  idle: 8,
  unknown: 9,
};

export function HerdrAgentList({
  agents,
  workspaces,
  tabs = [],
  selectedAgent,
  grouped,
  busy,
  onToggleGrouping,
  open,
  request,
}: {
  agents: HerdrPane[];
  workspaces: HerdrWorkspace[];
  tabs?: HerdrSnapshot["tabs"];
  selectedAgent?: Pick<HerdrTarget, "pane_id" | "terminal_id" | "workspace_id">;
  grouped: boolean;
  busy: boolean;
  onToggleGrouping: () => void;
  open: (agent: HerdrPane) => void;
  request?: (mode: HerdrDialogRequest["mode"], pane: HerdrPane) => void;
}) {
  const { t, i18n } = useTranslation();
  const workspaceNames = new Map(
    workspaces.map((w) => [w.workspace_id, w.label]),
  );
  const tabNames = new Map(tabs.map((tab) => [tab.tab_id, tab.label]));
  const workspaceName = (agent: HerdrPane) =>
    workspaceNames.get(agent.workspace_id) ?? agent.workspace_id;
  const group = (agent: HerdrPane) =>
    grouped
      ? t(`herdr.states.${agentDisplayState(agent)}`)
      : workspaceName(agent);
  const sorted = [...agents].sort((a, b) =>
    grouped
      ? stateOrder[agentDisplayState(a)] - stateOrder[agentDisplayState(b)] ||
        (b.status_ms ?? 0) - (a.status_ms ?? 0)
      : group(a).localeCompare(group(b)),
  );
  const counts = new Map<string, number>();
  for (const agent of sorted) {
    const key = group(agent);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const now = useCurrentTime();
  const age = (time?: number | null) => {
    if (!time || time > now) return "";
    const minutes = Math.floor((now - time) / 60_000);
    const unit = minutes >= 1440 ? "day" : minutes >= 60 ? "hour" : "minute";
    const divisor = unit === "day" ? 1440 : unit === "hour" ? 60 : 1;
    const text = new Intl.NumberFormat(i18n?.language, {
      style: "unit",
      unit,
      unitDisplay: "narrow",
    }).format(Math.max(1, Math.floor(minutes / divisor)));
    return minutes === 0 ? `<${text}` : text;
  };

  return (
    <section
      className="flex min-h-0 flex-1 flex-col"
      aria-label={t("herdr.agents")}
    >
      <div className="flex h-9 shrink-0 items-center gap-1 px-3 text-xs">
        <span className="min-w-0 flex-1 font-medium text-muted">
          {t("herdr.agents")}
        </span>
        <button
          className="app-button-ghost px-1 text-muted"
          aria-label={t(grouped ? "herdr.byWorkspace" : "herdr.byState")}
          title={t(grouped ? "herdr.byWorkspace" : "herdr.byState")}
          onClick={() => onToggleGrouping()}
        >
          {grouped ? <Clock3 size={14} /> : <Layers size={14} />}
        </button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2"
        onKeyDown={navigateHerdrList}
      >
        {sorted.map((a, index) => {
          const state = agentDisplayState(a);
          const selected =
            selectedAgent?.workspace_id === a.workspace_id &&
            sameHerdrPane(selectedAgent, a);
          const space = workspaceName(a);
          const tab = tabNames.get(a.tab_id);
          const title = agentDetail(a, tab);
          const label = grouped ? space : title || a.agent || space;
          const detail = grouped && title && title !== label ? title : "";
          return (
            <Fragment key={a.pane_id}>
              {(!index || group(sorted[index - 1]) !== group(a)) && (
                <h3 className="flex gap-1.5 px-1 pt-2 pb-1 text-xs text-muted">
                  <span
                    className={cn(
                      grouped &&
                        (state === "working" || state === "attention") &&
                        "text-warning",
                      grouped && state === "done" && "text-accent-light",
                      grouped && state === "error" && "text-danger",
                    )}
                  >
                    {group(a)}
                  </span>
                  <span>{counts.get(group(a))}</span>
                </h3>
              )}
              <div className="group relative">
                <button
                  data-herdr-item
                  disabled={busy}
                  className={cn(
                    "relative flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                    selected
                      ? "bg-surface-active text-primary before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-accent"
                      : "hover:bg-surface-hover",
                  )}
                  title={detail ? `${label} · ${detail}` : label}
                  aria-pressed={selected}
                  onClick={() => open(a)}
                >
                  <AgentIcon
                    agentKey={a.agent ?? ""}
                    className="h-4 w-4 rounded-sm"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{label}</span>
                    {detail && <span className="text-muted"> · {detail}</span>}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-muted tabular-nums",
                      request &&
                        "group-hover:invisible group-hover:min-w-[60px] group-focus-within:invisible group-focus-within:min-w-[60px] [@media(hover:none)]:invisible [@media(hover:none)]:min-w-[60px]",
                    )}
                  >
                    {!grouped && agentNeedsAttention(a)
                      ? t(`herdr.states.${state}`)
                      : age(a.status_ms)}
                  </span>
                  <HerdrStatus state={state} />
                  {state === "attention" && (
                    <HerdrStatus state={agentRuntimeState(a)} />
                  )}
                </button>
                {request && (
                  <div className="pointer-events-none absolute right-8 top-1/2 flex -translate-y-1/2 items-center rounded bg-surface opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
                    {(["prompt", "output", "interrupt"] as const).map(
                      (mode) => (
                        <button
                          key={mode}
                          className={button}
                          aria-label={`${t(`herdr.dialog.${mode}`)} ${a.name ?? a.agent ?? a.pane_id}`}
                          title={t(`herdr.dialog.${mode}`)}
                          disabled={
                            busy ||
                            (mode === "prompt" &&
                              !["idle", "done", "working"].includes(
                                a.agent_status,
                              )) ||
                            (mode === "interrupt" &&
                              a.agent_status !== "working")
                          }
                          onClick={() => request(mode, a)}
                        >
                          {mode === "prompt" ? (
                            <Send size={12} />
                          ) : mode === "output" ? (
                            <FileText size={12} />
                          ) : (
                            <Square size={12} />
                          )}
                        </button>
                      ),
                    )}
                  </div>
                )}
              </div>
            </Fragment>
          );
        })}
        {!agents.length && (
          <p className="p-3 text-xs text-muted">{t("herdr.noMatches")}</p>
        )}
      </div>
    </section>
  );
}
