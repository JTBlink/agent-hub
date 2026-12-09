import { useEffect, useState } from "react";
import {
  getHerdrInventory,
  getHerdrSnapshot,
  herdrEnabled,
  type HerdrSessionInfo,
} from "@app/herdr";
import {
  TASK_AGENT_RUNS_CHANGED,
  type TaskAgentPane,
} from "../lib/taskAgentRun";

const empty: TaskAgentPane[] = [];

export function useTaskAgentRuns(active: boolean): readonly TaskAgentPane[] {
  const [panes, setPanes] = useState<TaskAgentPane[]>(empty);
  useEffect(() => {
    if (!herdrEnabled || !active) return;
    let disposed = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sessions: string[] = [];
    let inventoryAt = 0;
    const poll = async () => {
      if (disposed || pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        if (Date.now() >= inventoryAt) {
          const inventory = await getHerdrInventory();
          sessions = inventory.sessions
            .filter(
              ({ backend, running }: HerdrSessionInfo) =>
                backend === "core" && running,
            )
            .map(({ name }) => name);
          inventoryAt = Date.now() + 20_000;
        }
        if (disposed) return;
        const snapshots = await Promise.allSettled(
          sessions.map(async (session) => {
            const snapshot = await getHerdrSnapshot(session, {
              sharePending: true,
            });
            const paths = new Map(
              snapshot.workspaces.map((workspace) => [
                workspace.workspace_id,
                workspace.worktree?.checkout_path ?? workspace.directory,
              ]),
            );
            return snapshot.agents.map((pane) => ({
              session,
              pane,
              path: paths.get(pane.workspace_id) ?? pane.cwd ?? undefined,
            }));
          }),
        );
        if (!disposed) {
          setPanes(
            snapshots.flatMap((result) =>
              result.status === "fulfilled" ? result.value : [],
            ),
          );
        }
      } catch {
        if (!disposed) setPanes(empty);
      } finally {
        pending = false;
        if (!disposed) timer = setTimeout(() => void poll(), 3000);
      }
    };
    const wake = () => {
      if (timer) clearTimeout(timer);
      inventoryAt = 0;
      void poll();
    };
    void poll();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener(TASK_AGENT_RUNS_CHANGED, wake);
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener(TASK_AGENT_RUNS_CHANGED, wake);
    };
  }, [active]);
  return active ? panes : empty;
}
