import { herdrEventsLive, onHerdrChange } from "./herdrEvents";

/** Why a view reads again. Only a pushed change may be answered from the event stream. */
export type RefreshReason = "requested" | "pushed" | "due";

const weight: Record<RefreshReason, number> = {
  due: 0,
  pushed: 1,
  requested: 2,
};

/** The fallback interval once changes of the session are pushed. */
export const STREAMED_REFRESH_MS = 10_000;

/** A view's own interval, relaxed while the Core pushes the session's changes. */
export const refreshDelay = (session: string, polling: number) =>
  herdrEventsLive(session) ? Math.max(polling, STREAMED_REFRESH_MS) : polling;

/**
 * Keeps one view current: reads once at a time, again when the Core pushes a
 * change for `scope`, and on a timer that lists afresh so a wrong stream heals.
 * A request that arrives during a read runs once more after it.
 */
export function followHerdr({
  session,
  scope,
  read,
  delay,
}: {
  session: string;
  /** The machine to follow, or nothing to follow no pushes. */
  scope?: string;
  read: (reason: RefreshReason) => Promise<void>;
  delay: () => number;
}) {
  let stopped = false;
  let running = false;
  let queued: RefreshReason | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dueAt = 0;
  const run = async (reason: RefreshReason) => {
    // A busy stream must not postpone the authoritative read indefinitely.
    if (reason === "pushed" && performance.now() >= dueAt) reason = "due";
    running = true;
    try {
      await read(reason);
    } finally {
      running = false;
      if (!stopped) {
        const next = queued;
        queued = undefined;
        const now = performance.now();
        const deadline = now + delay();
        dueAt = reason === "pushed" ? Math.min(dueAt, deadline) : deadline;
        timer = setTimeout(
          () => void run(next ?? "due"),
          next ? 0 : Math.max(0, dueAt - now),
        );
      }
    }
  };
  const refresh = (reason: RefreshReason = "due") => {
    if (stopped) return;
    if (running) {
      if (!queued || weight[reason] > weight[queued]) queued = reason;
      return;
    }
    clearTimeout(timer);
    void run(reason);
  };
  const unwatch =
    scope === undefined
      ? undefined
      : onHerdrChange(session, scope, () => refresh("pushed"));
  refresh("requested");
  return {
    refresh,
    stop: () => {
      stopped = true;
      unwatch?.();
      clearTimeout(timer);
    },
  };
}
