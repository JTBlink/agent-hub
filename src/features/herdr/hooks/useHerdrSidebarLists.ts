import { agentNeedsAttention } from "../lib/herdrAgentPresentation";
import { turnKey, usePendingSeen } from "../../../hooks/useViewedTurn";
import {
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
} from "../../../integrations/herdr/contracts";
import { useState } from "react";
import type { HerdrPane, HerdrSnapshot } from "../lib/herdrControlApi";
import {
  herdrWorkspaceVisibility,
  isHerdrAppSpace,
  orderHerdrWorkspaces,
} from "../lib/herdrWorkspaces";
import { useHerdrSidebarView } from "./useHerdrSidebarView";
import { useHerdrWorkspaceOrder } from "./useHerdrWorkspaceOrder";

export function useHerdrSidebarLists(
  session: string,
  snapshot: HerdrSnapshot | null,
  compact: boolean,
  coreSession: boolean,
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
  const allAgents = sessionAgents(
    session,
    snapshot,
    coreSession,
    hideStandalone,
    pending,
  );
  const agents = pendingOnly
    ? allAgents.filter(agentNeedsAttention)
    : allAgents;
  const { view, setView, viewTabs } = useHerdrSidebarView({
    agents: allAgents,
    coreSession,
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

export function sessionAgents(
  session: string,
  snapshot: HerdrSnapshot | null,
  coreSession: boolean,
  hideStandalone: boolean,
  pending: ReadonlySet<string>,
) {
  const allAgents: HerdrPane[] = [];
  for (const agent of snapshot?.agents ?? []) {
    if (hideStandalone && !isHerdrAppSpace(agent.workspace_id)) continue;
    const seen =
      coreSession &&
      (agent.display_status ?? agent.agent_status) === HERDR_AGENT_DONE &&
      pending.has(
        turnKey(session, agent.pane_id, agent.terminal_id, agent.revision),
      );
    allAgents.push(
      seen ? { ...agent, display_status: HERDR_AGENT_IDLE } : agent,
    );
  }
  return allAgents;
}
