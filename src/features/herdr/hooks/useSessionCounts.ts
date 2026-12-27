import { useEffect, useRef, useState } from "react";
import { usePendingSeen } from "../../../hooks/useViewedTurn";
import { getHerdrSnapshot } from "../api";
import { followHerdr } from "../lib/herdrRefresh";
import {
  listMachines,
  remoteSnapshot,
  type RemoteSnapshot,
} from "../remote/api";
import { remoteScope } from "../remote/navigation";
import {
  collectRemoteAgents,
  type useRemoteAgents,
} from "../remote/useRemoteAgents";
import { sessionAgents } from "./useHerdrSidebarLists";
import { agentCounts } from "./useHerdrSidebarView";
import type { useHerdrSnapshot } from "./useHerdrSnapshot";

type Counts = ReturnType<typeof agentCounts> & { stale?: boolean };

async function readCounts(
  name: string,
  core: boolean,
  showStandalone: boolean,
  pending: ReadonlySet<string>,
  stopped: () => boolean,
) {
  const snapshot = await getHerdrSnapshot(name, {
    sharePending: true,
  });
  if (stopped()) return;
  const agents = sessionAgents(
    name,
    snapshot,
    core,
    core && !showStandalone,
    pending,
  );
  if (core) {
    const machines = await listMachines(name);
    const layouts = new Map<string, RemoteSnapshot>();
    for (const machine of machines) {
      if (stopped()) return;
      if (machine.state !== "connected") continue;
      const value = await remoteSnapshot(name, machine);
      if (value) layouts.set(remoteScope({ session: name, machine }), value);
    }
    agents.push(
      ...collectRemoteAgents(
        name,
        machines,
        null,
        (scope) => ({ value: layouts.get(scope) }),
        pending,
        { standalone: "", unnamed: "" },
        showStandalone,
      ).agents,
    );
  }
  return agentCounts(agents, core);
}

// Keep only counts for other sessions. Their panes must never enter the active list.
export function useSessionCounts(
  active: boolean,
  source: ReturnType<typeof useHerdrSnapshot>,
  showStandalone: boolean,
  current: ReturnType<typeof useRemoteAgents>,
) {
  const { session, inventory } = source;
  const pending = usePendingSeen();
  const [others, setOthers] = useState(new Map<string, Counts>());
  const refresh = useRef<() => void>(undefined);
  useEffect(() => {
    if (!active || !inventory?.installed) return;
    const peers = inventory.sessions.filter(
      (item) => item.running && item.name !== session,
    );
    if (!peers.length) return;
    let stopped = false;
    const follow = followHerdr({
      session,
      delay: () => 10000,
      read: async () => {
        const next = new Map<string, Counts>();
        const failed = new Set<string>();
        for (const item of peers) {
          if (stopped || document.visibilityState === "hidden") return;
          const name = item.name;
          const core = item.backend
            ? item.backend === "core"
            : !!inventory.core;
          try {
            const value = await readCounts(
              name,
              core,
              showStandalone,
              pending,
              () => stopped,
            );
            if (value) next.set(name, value);
          } catch {
            failed.add(name);
          }
        }
        if (!stopped)
          setOthers((previous) => {
            const result = new Map(next);
            for (const name of failed) {
              const last = previous.get(name);
              result.set(name, {
                ...(last ?? agentCounts([], false)),
                stale: true,
              });
            }
            return result;
          });
      },
    });
    refresh.current = () => follow.refresh("requested");
    const wake = () => follow.refresh();
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      refresh.current = undefined;
      follow.stop();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [active, inventory, session, showStandalone, pending]);
  const counts = new Map<string, Counts>();
  let otherPending = 0;
  for (const item of inventory?.sessions ?? []) {
    if (!item.running) continue;
    const value =
      item.name === session
        ? {
            total: current.list.total ?? 0,
            pendingCount: current.viewTabs.pendingCount,
            completedCount: current.viewTabs.completedCount ?? 0,
          }
        : others.get(item.name);
    if (!value) continue;
    counts.set(item.name, value);
    if (item.name !== session) otherPending += value.pendingCount;
  }
  return { counts, otherPending, refresh: () => refresh.current?.() };
}
