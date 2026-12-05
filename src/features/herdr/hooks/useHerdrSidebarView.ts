import { useId, useState } from "react";
import type { HerdrPane } from "../api";
import type { HerdrSidebarView } from "../components/HerdrSidebarViewTabs";

export function useHerdrSidebarView({
  agents,
  onReviewPending,
}: {
  agents: HerdrPane[];
  onReviewPending: () => void;
}) {
  const id = useId();
  const [view, setView] = useState<HerdrSidebarView>("workspaces");
  const pendingCount = agents.filter(
    (agent) => (agent.display_status ?? agent.agent_status) === "blocked",
  ).length;
  return {
    view,
    setView,
    viewTabs: {
      id,
      value: view,
      pendingCount,
      onChange: (next: HerdrSidebarView) => {
        if (next === "agents" && pendingCount > 0) onReviewPending();
        setView(next);
      },
    },
  };
}
