import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { HerdrProjectMembership } from "../../../integrations/herdr/contracts";
import { useCurrentHerdrSession } from "../lib/currentHerdrSession";
import {
  herdrProjectMembership,
  type HerdrProjectSession,
} from "../lib/herdrProjectSessions";

// Every title bar menu filters by the same read.
let rows: HerdrProjectSession[] | undefined;
let pending: Promise<void> | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(next: HerdrProjectSession[] | undefined) {
  rows = next;
  for (const listener of listeners) listener();
}

function refresh() {
  // Keep the last confirmed rows while reading instead of flashing the unfiltered list.
  pending ??= invoke<HerdrProjectSession[]>("herdr_project_sessions")
    // Missing evidence must not create a misleading session label or hide projects.
    .then(publish, () => publish(undefined))
    .finally(() => {
      pending = undefined;
    });
}

/** Read on menu open; membership is relative to the session the Herdr side panel shows. */
export function useHerdrProjectSessions(projectPaths: readonly string[] = []): {
  sessions?: HerdrProjectMembership;
  refresh?: () => void;
} {
  const current = useCurrentHerdrSession();
  const shared = useSyncExternalStore(subscribe, () => rows);
  return {
    sessions: shared && herdrProjectMembership(shared, projectPaths, current),
    refresh,
  };
}
