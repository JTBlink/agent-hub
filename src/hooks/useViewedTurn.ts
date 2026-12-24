import {
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
} from "../integrations/herdr/contracts";
import {
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react";

/** Terminal identities are local to one Core source and machine. */
export function turnKey(
  scope: string,
  address: string,
  identity: string,
  turn: number,
) {
  return JSON.stringify([scope, address, identity, turn]);
}

export interface ViewerTurn {
  key: string;
  status: string | null | undefined;
  acknowledge: () => Promise<unknown>;
}

// Each WebView shares writes across viewers and projects their progress
// into both lists. A label can arrive before or after the IPC reply.
const writes = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const awaitingLabel = new Map<
  string,
  ReturnType<typeof setTimeout> | undefined
>();
let pending: ReadonlySet<string> = new Set();
function publish() {
  pending = new Set(awaitingLabel.keys());
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function usePendingSeen() {
  return useSyncExternalStore(subscribe, () => pending);
}

function confirmed(key: string) {
  clearTimeout(awaitingLabel.get(key));
  if (awaitingLabel.delete(key)) publish();
}

function write(turn: ViewerTurn) {
  const { key } = turn;
  const existing = writes.get(key);
  if (existing) return existing;
  // The cached idle state can predate focus. The backend rechecks the
  // current label and turn before writing, including a missing label.
  const request = turn
    .acknowledge()
    .then(
      () => {
        if (awaitingLabel.has(key))
          awaitingLabel.set(
            key,
            setTimeout(() => confirmed(key), 10_000),
          );
      },
      (error) => {
        confirmed(key);
        throw error;
      },
    )
    .finally(() => writes.delete(key));
  writes.set(key, request);
  if (turn.status === HERDR_AGENT_DONE) {
    clearTimeout(awaitingLabel.get(key));
    awaitingLabel.set(key, undefined);
    publish();
  }
  return request;
}

/** Once per uninterrupted view of a turn, including non-focused split panes. */
export function useViewedTurn(
  element: RefObject<HTMLElement | null>,
  turn: ViewerTurn | undefined,
) {
  const latest = useRef(turn);
  useLayoutEffect(() => {
    latest.current = turn;
    if (turn?.status === HERDR_AGENT_IDLE) confirmed(turn.key);
  }, [turn]);
  const key = turn?.status && turn.status !== "unknown" ? turn.key : undefined;
  useLayoutEffect(() => {
    const node = element.current;
    if (!key || !node) return;
    let stopped = false;
    let looked = false;
    let intersecting = typeof IntersectionObserver === "undefined";
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let visit = 0;
    const reset = () => {
      visit++;
      clearTimeout(retry);
      looked = false;
      attempts = 0;
    };
    const check = () => {
      if (stopped) return;
      if (
        !intersecting ||
        !document.hasFocus() ||
        document.visibilityState !== "visible"
      ) {
        reset();
        return;
      }
      const current = latest.current;
      if (looked || !current || current.key !== key) return;
      looked = true;
      const started = visit;
      void write(current).catch((error) => {
        if (stopped || started !== visit) return;
        if (++attempts > 3) {
          console.warn("Could not mark the visible Herdr turn seen", error);
          return;
        }
        retry = setTimeout(
          () => {
            looked = false;
            check();
          },
          1000 * 2 ** (attempts - 1),
        );
      });
    };
    const observer = intersecting
      ? undefined
      : new IntersectionObserver(([entry]) => {
          intersecting =
            entry.isIntersecting &&
            entry.intersectionRect.width > 0 &&
            entry.intersectionRect.height > 0;
          check();
        });
    observer?.observe(node);
    window.addEventListener("focus", check);
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", check);
    check();
    return () => {
      stopped = true;
      reset();
      observer?.disconnect();
      window.removeEventListener("focus", check);
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", check);
    };
  }, [element, key]);
}
