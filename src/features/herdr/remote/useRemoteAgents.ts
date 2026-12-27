import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import type { HerdrAgentList } from "../components/HerdrAgentList";
import type { HerdrSidebarViewTabs } from "../components/HerdrSidebarViewTabs";
import { agentNeedsAttention } from "../lib/herdrAgentPresentation";
import type {
  HerdrPane,
  HerdrSnapshot,
  HerdrWorkspace,
} from "../lib/herdrControlApi";
import { turnKey, usePendingSeen } from "../../../hooks/useViewedTurn";
import {
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
} from "../../../integrations/herdr/contracts";
import {
  pinRemote,
  type Machine,
  type RemotePane,
  type RemoteSnapshot,
} from "./api";
import {
  remoteScope,
  standaloneSpace,
  type RemoteLocation,
} from "./navigation";
import { reloadRemoteState, useRemoteStates } from "./remoteState";
import {
  remoteAgentKind,
  remoteTabTitle,
  remoteWorkspaceRow,
} from "./workspacePresentation";

type AgentList = ComponentProps<typeof HerdrAgentList>;
type ViewTabs = ComponentProps<typeof HerdrSidebarViewTabs>;

export interface MachineAgentLists {
  list: AgentList;
  viewTabs: ViewTabs & {
    onChange: (
      next: ViewTabs["value"],
      remote: { pending: number; completed: number },
    ) => void;
  };
  showStandalone: boolean;
  /** Whether the local list filters would keep this remote agent. */
  include: (agent: HerdrPane) => boolean;
}

type Origin = { scope: string; target: RemoteLocation & { pane: string } };
type Layout = (scope: string) => { value?: RemoteSnapshot };
type SpaceLabels = Parameters<typeof remoteWorkspaceRow>[2];

/** The agents of every reachable machine, as rows of the local agent list. */
export function collectRemoteAgents(
  session: string,
  machines: readonly Machine[],
  routed: RemoteLocation | null,
  layoutOf: Layout,
  pending: ReadonlySet<string>,
  labels: SpaceLabels,
  showStandalone: boolean,
) {
  const routedScope = routed && remoteScope(routed);
  const agents: HerdrPane[] = [];
  const workspaces: HerdrWorkspace[] = [];
  const tabs: HerdrSnapshot["tabs"] = [];
  const origins = new Map<string, Origin>();
  let focused: HerdrPane | undefined;
  let hasStandalone = false;

  // Herdr orders remote blocks by machine name, independently of sidebar pins.
  const ordered = [...machines].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const machine of ordered) {
    const scope = remoteScope({ session, machine });
    const focus = scope === routedScope ? routed : undefined;
    const spaces = layoutOf(scope).value?.spaces ?? [];
    // The sidebar keeps showing the last layout of a disconnected machine.
    hasStandalone ||= spaces.some((space) => space.id === standaloneSpace);
    if (machine.state !== "connected" && !focus) continue;
    // Addresses repeat across machines, so every id carries its machine.
    const key = (...parts: string[]) => JSON.stringify([scope, ...parts]);
    const focusedSpace = focus
      ? spaces.find((space) => space.id === (focus.space ?? spaces[0]?.id))
      : undefined;
    const focusedTab =
      focusedSpace?.tabs.find((tab) => tab.id === focus?.tab) ??
      focusedSpace?.tabs[0];
    const focusedPane =
      focusedTab?.panes.find((pane) => pane.address === focus?.pane) ??
      focusedTab?.panes[0];
    for (const space of spaces) {
      if (!showStandalone && space.id === standaloneSpace) continue;
      const row = remoteWorkspaceRow(space, key(space.id), labels);
      workspaces.push(row);
      for (const tab of space.tabs) {
        const tabId = key(space.id, tab.id);
        tabs.push({
          tab_id: tabId,
          workspace_id: row.workspace_id,
          label: remoteTabTitle(tab) || "",
        });
        for (const pane of tab.panes) {
          if (!pane.app) continue;
          const agent = remoteAgentRow(pane, {
            pane_id: key(pane.address),
            workspace_id: row.workspace_id,
            tab_id: tabId,
            focused: pane === focusedPane,
          });
          if (
            (agent.display_status ?? agent.agent_status) === HERDR_AGENT_DONE &&
            pending.has(
              turnKey(scope, pane.address, pane.identity, agent.revision),
            )
          )
            agent.display_status = HERDR_AGENT_IDLE;
          agents.push(agent);
          if (agent.focused) focused = agent;
          origins.set(agent.pane_id, {
            scope,
            target: {
              session,
              machine,
              space: space.id,
              tab: tab.id,
              pane: pane.address,
            },
          });
        }
      }
    }
  }
  return { agents, workspaces, tabs, origins, focused, hasStandalone };
}

function remoteAgentRow(
  pane: RemotePane,
  place: Pick<HerdrPane, "pane_id" | "workspace_id" | "tab_id" | "focused">,
): HerdrPane {
  const failed = pane.status === "error";
  return {
    ...place,
    terminal_id: pane.identity,
    cwd: pane.cwd || null,
    revision: pane.turn ?? 0,
    agent_status: failed ? "blocked" : pane.status || "unknown",
    attention_kind: failed ? "error" : pane.attention_kind,
    agent: remoteAgentKind(pane.app) ?? null,
    name: pane.name,
    title: pane.title,
    pane_title: pane.name,
    agent_session: null,
    display_status: failed ? null : pane.display_status,
    status_ms: pane.status_ms,
    pinned: pane.pinned,
  };
}

/** Adds every reachable machine's agents to the local agent list. */
export function useRemoteAgents(
  session: string,
  machines: readonly Machine[],
  routed: RemoteLocation | null,
  local: MachineAgentLists,
  open: (target: RemoteLocation) => void,
) {
  const { t } = useTranslation();
  const { agents, workspaces, tabs, origins, focused, hasStandalone } =
    collectRemoteAgents(
      session,
      machines,
      routed,
      useRemoteStates(),
      usePendingSeen(),
      {
        standalone: t("herdr.remote.standalone"),
        unnamed: t("herdr.remote.unnamedSpace"),
      },
      local.showStandalone,
    );
  const listed = agents.filter(local.include);

  const setLocalPinned = local.list.setPinned;
  const list: AgentList = {
    ...local.list,
    agents: [...local.list.agents, ...listed],
    total: (local.list.total ?? local.list.agents.length) + agents.length,
    workspaces: [...local.list.workspaces, ...workspaces],
    tabs: [...(local.list.tabs ?? []), ...tabs],
    selectedAgent: routed ? focused : local.list.selectedAgent,
    machine: (agent) => origins.get(agent.pane_id)?.target.machine.name,
    open: (agent) => {
      const origin = origins.get(agent.pane_id);
      if (!origin) return local.list.open(agent);
      open(origin.target);
    },
    setPinned:
      setLocalPinned || agents.length
        ? async (agent, pinned) => {
            const origin = origins.get(agent.pane_id);
            if (!origin) return setLocalPinned?.(agent, pinned);
            const { scope, target } = origin;
            const { machine } = target;
            try {
              await pinRemote(
                session,
                machine,
                { address: target.pane, identity: agent.terminal_id },
                pinned,
              );
            } finally {
              void reloadRemoteState(scope, session, machine);
            }
          }
        : undefined,
  };
  const remoteCompleted = agents.filter(
    (a) => (a.display_status ?? a.agent_status) === HERDR_AGENT_DONE,
  ).length;
  const remotePending = agents.filter(agentNeedsAttention).length;
  const viewTabs: ViewTabs = {
    ...local.viewTabs,
    completedCount: (local.viewTabs.completedCount ?? 0) + remoteCompleted,
    onChange: (next) =>
      local.viewTabs.onChange(next, {
        pending: remotePending,
        completed: remoteCompleted,
      }),
    pendingCount: local.viewTabs.pendingCount + remotePending,
  };
  return { list, viewTabs, hasStandalone };
}
