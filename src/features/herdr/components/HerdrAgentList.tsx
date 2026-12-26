import { Fragment } from "react";
import { Clock3, Layers } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { HerdrSnapshot, HerdrTarget, HerdrWorkspace } from "../api";
import {
  type SidebarAgent,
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
import { HerdrAgentPinButton } from "./HerdrAgentPinButton";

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
  total = agents.length,
  session,
  workspaces,
  tabs = [],
  selectedAgent,
  grouped,
  busy,
  onToggleGrouping,
  open,
  setPinned,
  machine,
}: {
  agents: SidebarAgent[];
  total?: number;
  session?: string;
  workspaces: HerdrWorkspace[];
  tabs?: HerdrSnapshot["tabs"];
  selectedAgent?: Pick<HerdrTarget, "pane_id" | "terminal_id" | "workspace_id">;
  grouped: boolean;
  busy: boolean;
  onToggleGrouping: () => void;
  open: (agent: SidebarAgent) => void;
  setPinned?: (pane: SidebarAgent, pinned: boolean) => Promise<void>;
  /** Names the machine of an agent that runs on another one. */
  machine?: (agent: SidebarAgent) => string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const workspaceNames = new Map(
    workspaces.map((w) => [w.workspace_id, w.label]),
  );
  const tabNames = new Map(tabs.map((tab) => [tab.tab_id, tab.label]));
  const workspaceName = (agent: SidebarAgent) =>
    agent.source?.space ??
    workspaceNames.get(agent.workspace_id) ??
    agent.workspace_id;
  const group = (agent: SidebarAgent) =>
    agent.pinned
      ? null
      : grouped
        ? t(`herdr.states.${agentDisplayState(agent)}`)
        : workspaceName(agent);
  const sorted = [...agents].sort((a, b) => {
    const pinOrder = Number(!!b.pinned) - Number(!!a.pinned);
    if (pinOrder) return pinOrder;
    return grouped
      ? stateOrder[agentDisplayState(a)] - stateOrder[agentDisplayState(b)] ||
          (b.status_ms ?? 0) - (a.status_ms ?? 0)
      : workspaceName(a).localeCompare(workspaceName(b));
  });
  const counts = new Map<string | null, number>();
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
          {t("herdr.agents")} <span className="tabular-nums">{total}</span>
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
          const section = group(a);
          const colorState = grouped && section !== null;
          const selected =
            (!a.source || a.source.session === session) &&
            selectedAgent?.workspace_id === a.workspace_id &&
            sameHerdrPane(selectedAgent, a);
          const space = workspaceName(a);
          const tab = a.source ? a.source.tab : tabNames.get(a.tab_id);
          const title = agentDetail(a, tab);
          const showWorkspace = grouped || a.pinned;
          const label = showWorkspace ? space : title || a.agent || space;
          const detail = showWorkspace && title !== label ? title : "";
          const host = a.source?.label ?? machine?.(a);
          const canPin = setPinned && (a.source?.core ?? true);
          const text = detail ? `${label} · ${detail}` : label;
          return (
            <Fragment key={JSON.stringify([a.source?.session, a.pane_id])}>
              {(!index || group(sorted[index - 1]) !== section) && (
                <h3 className="flex gap-1.5 px-1 pt-2 pb-1 text-xs text-muted">
                  <span
                    className={cn(
                      colorState &&
                        (state === "working" || state === "attention") &&
                        "text-warning",
                      colorState && state === "done" && "text-accent-light",
                      colorState && state === "error" && "text-danger",
                    )}
                  >
                    {section ?? t("herdr.pinnedAgents")}
                  </span>
                  <span>{counts.get(section)}</span>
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
                  title={host ? `${text} · ${host}` : text}
                  aria-pressed={selected}
                  onClick={() => open(a)}
                >
                  <AgentIcon
                    agentKey={a.agent ?? ""}
                    className="h-4 w-4 rounded-sm"
                  />
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                    <span className="grow truncate">
                      <span className="font-medium">{label}</span>
                      {detail && (
                        <span className="text-muted"> · {detail}</span>
                      )}
                    </span>
                    {host && (
                      <span className="max-w-full whitespace-normal text-[10px] text-muted [overflow-wrap:anywhere]">
                        {host}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-muted tabular-nums",
                      canPin &&
                        "group-hover:invisible group-hover:min-w-5 group-focus-within:invisible group-focus-within:min-w-5 [@media(hover:none)]:invisible [@media(hover:none)]:min-w-5",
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
                {canPin && (
                  <HerdrAgentPinButton
                    key={a.terminal_id}
                    label={detail || label}
                    pinned={!!a.pinned}
                    disabled={busy}
                    doubleStatus={state === "attention"}
                    onChange={(pinned) => setPinned(a, pinned)}
                  />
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
