import {
  agentNeedsAttention,
  type SidebarAgent,
} from "../lib/herdrAgentPresentation";
import { turnKey, usePendingSeen } from "../../../hooks/useViewedTurn";
import {
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
} from "../../../integrations/herdr/contracts";
import { useState } from "react";
import type { HerdrSessionInfo, HerdrSnapshot } from "../lib/herdrControlApi";
import {
  herdrWorkspaceVisibility,
  orderHerdrWorkspaces,
} from "../lib/herdrWorkspaces";
import { useHerdrSidebarView } from "./useHerdrSidebarView";
import { useHerdrWorkspaceOrder } from "./useHerdrWorkspaceOrder";

export function useHerdrSidebarLists(
  session: string,
  snapshot: HerdrSnapshot | null,
  compact: boolean,
  coreSession: boolean,
  sessions?: HerdrSessionInfo[],
  snapshots?: ReadonlyMap<string, HerdrSnapshot>,
) {
  const allSpaces = snapshot?.workspaces ?? [];
  const workspaceOrder = useHerdrWorkspaceOrder(session, allSpaces);
  const orderedWorkspaces = orderHerdrWorkspaces(
    allSpaces,
    workspaceOrder.order,
  );
  const [workspaceFilter, setWorkspaceFilter] = useState({
    session: "",
    id: "",
  });
  const [pendingOnly, setPendingOnly] = useState(false);
  const [showStandalone, setShowStandalone] = useState(false);
  const [grouped, setGrouped] = useState(true);
  const hideStandalone = compact && !showStandalone;
  const { rows: workspaceRows, standaloneCount } = herdrWorkspaceVisibility(
    orderedWorkspaces,
    !!hideStandalone,
  );
  const filterId =
    workspaceFilter.session === session &&
    workspaceRows.some((w) => w.workspace_id === workspaceFilter.id)
      ? workspaceFilter.id
      : "";
  const spaces = workspaceRows.filter(
    (w) => !filterId || w.workspace_id === filterId,
  );
  const pending = usePendingSeen();
  const allAgents: SidebarAgent[] = [];
  const running: HerdrSessionInfo[] = sessions?.filter(
    (item) => item.running,
  ) ?? [{ name: session, default: true, running: true }];
  for (const item of running) {
    const value = item.name === session ? snapshot : snapshots?.get(item.name);
    if (!value?.agents.length) continue;
    const core = item.backend ? item.backend === "core" : coreSession;
    const label =
      item.label && item.backend
        ? (item.backend === "core" ? "HC" : "TUI") + " · " + item.label
        : (item.label ?? item.name);
    const names = new Map(
      value.workspaces.map((space) => [space.workspace_id, space.label]),
    );
    const tabs = new Map(value.tabs.map((tab) => [tab.tab_id, tab.label]));
    for (const agent of value.agents) {
      const seen =
        core &&
        (agent.display_status ?? agent.agent_status) === HERDR_AGENT_DONE &&
        pending.has(
          turnKey(item.name, agent.pane_id, agent.terminal_id, agent.revision),
        );
      allAgents.push({
        ...agent,
        ...(seen ? { display_status: HERDR_AGENT_IDLE } : {}),
        source: {
          session: item.name,
          core,
          label: running.length > 1 ? label : undefined,
          space: names.get(agent.workspace_id) ?? agent.workspace_id,
          tab: tabs.get(agent.tab_id),
        },
      });
    }
  }
  const agents = pendingOnly
    ? allAgents.filter(agentNeedsAttention)
    : allAgents;
  const { view, setView, viewTabs } = useHerdrSidebarView({
    agents: allAgents,
    onReviewNotifications: (hasCompleted) => {
      if (hasCompleted) setPendingOnly(false);
    },
  });
  const setFilter = (id: string) => setWorkspaceFilter({ session, id });
  const togglePending = () => {
    setPendingOnly((value) => !value);
    setView("agents");
  };
  return {
    allSpaces,
    workspaceOrder,
    workspaceRows,
    standaloneCount,
    filterId,
    spaces,
    agents,
    totalAgents: allAgents.length,
    view,
    viewTabs,
    setFilter,
    togglePending,
    pendingOnly,
    showStandalone,
    setShowStandalone,
    grouped,
    setGrouped,
  };
}
