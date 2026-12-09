import { agentNeedsAttention } from "../lib/herdrAgentPresentation";
import { useState } from "react";
import type { HerdrSnapshot } from "../lib/herdrControlApi";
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
  const agents =
    snapshot?.agents.filter(
      (a) =>
        (!pendingOnly || agentNeedsAttention(a)) &&
        (!hideStandalone ||
          a.desktop_owned ||
          isHerdrAppSpace(a.workspace_id)) &&
        (!filterId || a.workspace_id === filterId),
    ) ?? [];
  const { view, setView, viewTabs } = useHerdrSidebarView({
    agents: snapshot?.agents ?? [],
    markCompletionsSeen: coreSession,
    onReviewNotifications: (hasCompleted) => {
      setWorkspaceFilter({ session, id: "" });
      setShowStandalone(true);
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
