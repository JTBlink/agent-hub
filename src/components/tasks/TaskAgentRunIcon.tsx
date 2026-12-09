import { Bot, CircleAlert, LoaderCircle } from "lucide-react";
import type { TaskAgentRunState } from "../../lib/taskAgentRun";

export function TaskAgentRunIcon({ state }: { state?: TaskAgentRunState }) {
  const Icon = state === "blocked" ? CircleAlert : state ? LoaderCircle : Bot;
  return (
    <Icon
      size={16}
      aria-hidden="true"
      className={
        state && state !== "blocked" ? "motion-safe:animate-spin" : undefined
      }
    />
  );
}
