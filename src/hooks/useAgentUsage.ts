import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState } from "react";
import { isTransientUsageFailure, type ProviderUsage } from "../lib/agentUsage";
import { consumeCodexResetCredit, getAgentUsage } from "../lib/tauri";

const POLL_MS = 5 * 60_000;
const RETRY_MS = 30_000;

function nextUsagePoll(snapshots: ProviderUsage[]): number {
  const now = Date.now();
  if (snapshots.length === 0) return now + POLL_MS;
  const due = Math.min(
    ...snapshots.map(({ status, updated_at, retry_after_seconds }) => {
      const delay =
        retry_after_seconds === null
          ? isTransientUsageFailure(status)
            ? RETRY_MS
            : POLL_MS
          : retry_after_seconds * 1000;
      return updated_at * 1000 + delay;
    }),
  );
  // Timestamps have second precision, and another window may still hold a cached result.
  return Math.max(now + 1000, due);
}

/** One owner in the application shell; route/project changes do not restart it. */
export function useAgentUsage() {
  const [snapshots, setSnapshots] = useState<ProviderUsage[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const generation = useRef(0);
  const nextPoll = useRef(0);

  const refresh = useCallback(async (manual = false) => {
    if (pending.current) return;
    const request = generation.current;
    pending.current = true;
    setLoading(true);
    try {
      const result = await getAgentUsage(manual);
      if (request !== generation.current) return;
      nextPoll.current = nextUsagePoll(result);
      setSnapshots(result);
      setFailed(false);
    } catch {
      if (request !== generation.current) return;
      nextPoll.current = Date.now() + RETRY_MS;
      setFailed(true);
      // An IPC failure must not leave old percentages looking current.
      setSnapshots([]);
    } finally {
      if (request === generation.current) {
        pending.current = false;
        setLoading(false);
      }
    }
  }, []);

  const consumeReset = useCallback(async (key: string, creditId?: string) => {
    if (pending.current) throw new Error("query_pending");
    const request = generation.current;
    pending.current = true;
    setLoading(true);
    try {
      const result = await consumeCodexResetCredit(key, creditId);
      if (request === generation.current) {
        setSnapshots((previous) => [
          ...previous.filter((snapshot) => snapshot.provider !== "codex"),
          ...(result.snapshot ? [result.snapshot] : []),
        ]);
        nextPoll.current = result.snapshot
          ? nextUsagePoll([result.snapshot])
          : Date.now() + RETRY_MS;
        setFailed(false);
      }
      return result;
    } catch (error) {
      if (request === generation.current) {
        setSnapshots((previous) =>
          previous.filter((snapshot) => snapshot.provider !== "codex"),
        );
        nextPoll.current = Date.now() + RETRY_MS;
      }
      throw error;
    } finally {
      if (request === generation.current) {
        pending.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let nativeFocused: boolean | undefined;
    let useDocumentFocus = !isTauri();
    const refreshActive = () => {
      const focused = useDocumentFocus ? document.hasFocus() : nativeFocused;
      if (!disposed && document.visibilityState === "visible" && focused)
        void refresh();
    };
    const onDocumentFocus = () => {
      if (useDocumentFocus) refreshActive();
    };

    const nativeWindow = useDocumentFocus ? null : getCurrentWindow();
    const focusListener = nativeWindow?.onFocusChanged(({ payload }) => {
      nativeFocused = payload;
      if (payload) refreshActive();
    });
    if (focusListener && nativeWindow) {
      void focusListener
        .then(async () => {
          if (disposed || nativeFocused !== undefined) return;
          const focused = await nativeWindow.isFocused();
          if (nativeFocused === undefined) {
            nativeFocused = focused;
            refreshActive();
          }
        })
        .catch(() => {
          useDocumentFocus = true;
          refreshActive();
        });
    } else {
      refreshActive();
    }
    const timer = window.setInterval(() => {
      if (Date.now() >= nextPoll.current) refreshActive();
    }, RETRY_MS);
    window.addEventListener("focus", onDocumentFocus);
    document.addEventListener("visibilitychange", refreshActive);
    return () => {
      disposed = true;
      generation.current += 1;
      pending.current = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onDocumentFocus);
      document.removeEventListener("visibilitychange", refreshActive);
      void focusListener?.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [refresh]);

  return { snapshots, loading, failed, refresh, consumeReset };
}
