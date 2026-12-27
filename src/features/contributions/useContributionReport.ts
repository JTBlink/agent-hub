import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import {
  contributionSyncEvent,
  getContributionState,
  openContributions,
  startContributionSync,
  type ContributionProgress,
  type ContributionState,
  type ContributionSyncEvent,
  type RepositoryProgress,
  type SyncSnapshot,
} from "./api";
import { sameScope, type Report, type RepositoryScope } from "./report";

/** Live state of one sync; `finished` accumulates per host in completion order. */
export type ContributionSync = {
  scope?: RepositoryScope;
  progress?: ContributionProgress;
  inventories?: SyncSnapshot["inventories"];
  finished: RepositoryProgress[];
  startedAt: number;
  scanStartedAt?: number;
};

/** Mirrors the backend's per-host accumulation, applied here to the deltas events carry. */
function advance(
  sync: ContributionSync,
  next: ContributionProgress,
): ContributionSync {
  if (next.stage !== "scanning") {
    const sameHost =
      next.stage === "finalizing" &&
      sync.progress?.stage === "scanning" &&
      sync.progress.host === next.host;
    return sameHost
      ? { ...sync, progress: next }
      : { ...sync, progress: next, finished: [], scanStartedAt: undefined };
  }
  const continuing =
    sync.progress?.stage === "scanning" && sync.progress.host === next.host;
  return {
    ...sync,
    progress: next,
    inventories: next.inventory
      ? { ...sync.inventories, [next.host]: next.inventory }
      : sync.inventories,
    finished: continuing
      ? [...sync.finished, ...next.finished]
      : [...next.finished],
    scanStartedAt: continuing ? sync.scanStartedAt : Date.now(),
  };
}

const attach = (snapshot: SyncSnapshot): ContributionSync => ({
  scope: snapshot.scope,
  progress: snapshot.progress ?? undefined,
  inventories: snapshot.inventories,
  finished: snapshot.finished,
  startedAt: snapshot.started_at,
  scanStartedAt: snapshot.scan_started_at ?? undefined,
});

type Screen = {
  scope: (scope: RepositoryScope) => void;
  report: (report: Report | undefined, syncedAt?: number) => void;
  sync: (
    next:
      | ContributionSync
      | undefined
      | ((sync: ContributionSync | undefined) => ContributionSync),
  ) => void;
  failed: (failed: boolean) => void;
  /** No sync is running any more, so a user-requested sync view can close. */
  settled: () => void;
};

/**
 * Keeps one page in step with the backend's sync for a platform.
 *
 * Events carry a per-platform sequence. A state read replaces everything up to its sequence, so
 * events are held while a read is in flight, late ones are dropped, and a gap triggers a read.
 * Reading and following stay in one closure because they share that sequence state and call
 * each other; splitting them would only pass the same four variables back and forth.
 */
function followSync(provider: TaskProvider, screen: Screen) {
  let live = true;
  let sequence = -1;
  let reported = -1;
  let held: ContributionSyncEvent[] | undefined;
  let unlisten: (() => void) | undefined;

  const read = async (fetch: typeof getContributionState) => {
    held ??= [];
    const state: ContributionState | undefined = await fetch(provider).catch(
      () => undefined,
    );
    const waiting = held ?? [];
    held = undefined;
    if (!live) return;
    if (!state) {
      screen.failed(true);
      if (fetch === getContributionState && !waiting.length) {
        screen.sync(undefined);
        screen.settled();
      }
    }
    // The report follows the newest read even when a sync started meanwhile.
    if (state && state.sequence > reported) {
      reported = state.sequence;
      screen.report(state.report ?? undefined, state.synced_at ?? undefined);
    }
    if (state && state.sequence >= sequence) {
      sequence = state.sequence;
      screen.scope(state.scope ?? state.report?.scope ?? "member");
      screen.failed(state.failed);
      screen.sync(state.sync ? attach(state.sync) : undefined);
      if (!state.sync) screen.settled();
    }
    waiting.forEach(follow);
  };
  const follow = (event: ContributionSyncEvent) => {
    if (!live || event.provider !== provider) return;
    if (held) return void held.push(event);
    if (event.sequence <= sequence) return;
    if (sequence >= 0 && event.sequence !== sequence + 1) {
      // An event went missing; the state has everything the lost ones carried.
      held = [event];
      return void read(getContributionState);
    }
    sequence = event.sequence;
    if (event.kind === "started") {
      screen.failed(false);
      screen.sync({
        scope: event.scope,
        finished: [],
        startedAt: event.started_at,
      });
    } else if (event.kind === "progress") {
      screen.sync((sync) =>
        advance(
          sync ?? { finished: [], startedAt: Date.now() },
          event.progress,
        ),
      );
    } else {
      // Keep the current scope until the matching report arrives. Otherwise
      // the prior scope's repositories briefly reappear between the two updates.
      // The report is read once per finished sync rather than carried by the event. A failed
      // sync is read too, so a report the account can no longer show is dropped.
      void read(getContributionState);
    }
  };

  return {
    /** Subscribe before the first read so no event falls between the two. */
    async connect() {
      const stop = await listen<ContributionSyncEvent>(
        contributionSyncEvent,
        ({ payload }) => follow(payload),
      ).catch(() => undefined);
      if (!live) return stop?.();
      unlisten = stop;
      await read(openContributions);
    },
    async start(restart: boolean, scope?: RepositoryScope) {
      screen.failed(false);
      try {
        const snapshot = await startContributionSync(provider, restart, scope);
        if (!live || snapshot.sequence < sequence) return true;
        sequence = snapshot.sequence;
        screen.sync(attach(snapshot));
        return true;
      } catch {
        if (!live) return false;
        if (!scope) screen.failed(true);
        screen.settled();
        return false;
      }
    },
    dispose() {
      live = false;
      unlisten?.();
    },
  };
}

/**
 * The platform's latest report plus the sync the backend may be running for it.
 *
 * The backend owns the sync and decides when opening the page needs one, so leaving the page
 * does not stop it and coming back attaches to the same progress.
 */
export function useContributionReport(provider: TaskProvider) {
  const [savedScope, setSavedScope] = useState<RepositoryScope>("member");
  const [opening, setOpening] = useState(true);
  const [report, setReport] = useState<Report>();
  const [syncedAt, setSyncedAt] = useState<number>();
  const [sync, setSync] = useState<ContributionSync>();
  const [failed, setFailed] = useState(false);
  // A sync the user started stays in view until it ends; background syncs do not.
  const [watching, setWatching] = useState(false);
  const feed = useRef<ReturnType<typeof followSync>>(undefined);
  useEffect(() => {
    const next = followSync(provider, {
      report: (next, time) => {
        setReport(next);
        setSyncedAt(time);
      },
      scope: setSavedScope,
      sync: setSync,
      failed: setFailed,
      settled: () => setWatching(false),
    });
    feed.current = next;
    void next.connect().then(() => {
      if (feed.current === next) setOpening(false);
    });
    return () => next.dispose();
  }, [provider]);

  const scope = sync?.scope ?? savedScope;
  // Never display the previous scope's inventory while replacing its report.
  return {
    scope,
    report: sameScope(scope, report?.scope ?? "member") ? report : undefined,
    /** When the shown report was read; a running sync has not changed it yet. */
    syncedAt,
    opening,
    busy: opening || watching || sync !== undefined,
    failed,
    sync,
    watching,
    /** Sync on the user's request, keeping the sync view in front until it ends. */
    refresh: async (nextScope?: RepositoryScope) => {
      setWatching(true);
      return (await feed.current?.start(false, nextScope)) ?? false;
    },
    /** Sync again for a changed account, dropping what the previous one could read. */
    refreshIdentity: () => {
      setReport(undefined);
      void feed.current?.start(true);
    },
  };
}
