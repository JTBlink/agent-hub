import { useId, useState } from "react";
import type { HerdrPane } from "../api";
import { agentNeedsAttention } from "../lib/herdrAgentPresentation";
import type { HerdrSidebarView } from "../components/HerdrSidebarViewTabs";

export function useHerdrSidebarView({
  agents,
  markCompletionsSeen,
  onReviewNotifications,
}: {
  agents: HerdrPane[];
  markCompletionsSeen: boolean;
  onReviewNotifications: (hasCompleted: boolean) => void;
}) {
  const id = useId();
  const [view, setView] = useState<HerdrSidebarView>("workspaces");
  let pendingCount = 0;
  let completedCount = 0;
  for (const agent of agents) {
    const status = agent.display_status ?? agent.agent_status;
    if (agentNeedsAttention(agent)) pendingCount++;
    if (markCompletionsSeen && status === "done") completedCount++;
  }
  return {
    view,
    setView,
    viewTabs: {
      id,
      value: view,
      pendingCount,
      completedCount,
      onChange: (
        next: HerdrSidebarView,
        remote = { pending: 0, completed: 0 },
      ) => {
        const completed = completedCount + remote.completed;
        if (next === "agents" && pendingCount + remote.pending + completed > 0)
          onReviewNotifications(completed > 0);
        setView(next);
      },
    },
  };
}
