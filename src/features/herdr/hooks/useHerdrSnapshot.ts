import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../api";
import { DEFAULT_HERDR_SESSION } from "../lib/herdrControlApi";
import { getErrorMessage } from "../../../lib/error";
import { LOCAL_SCOPE } from "../lib/herdrEvents";
import { followHerdr, refreshDelay } from "../lib/herdrRefresh";
import { useTranslation } from "react-i18next";

export function useHerdrSnapshot(active: boolean, pollLocal = true) {
  const { t } = useTranslation();
  const fallback = t("common.error");
  const [inventory, setInventory] = useState<Awaited<
    ReturnType<typeof api.getHerdrInventory>
  > | null>(null);
  const [selectedSession, setSelectedSession] = useState(DEFAULT_HERDR_SESSION);
  const session = inventory?.sessions.some((s) => s.name === selectedSession)
    ? selectedSession
    : (inventory?.sessions[0]?.name ?? DEFAULT_HERDR_SESSION);
  const backend = inventory?.sessions.find((s) => s.name === session)?.backend;
  const coreSession = backend ? backend === "core" : !!inventory?.core;
  const coreInstalled = inventory?.core_installed ?? inventory?.installed;
  const running = inventory?.sessions.some(
    (s) => s.name === session && s.running,
  );
  const [snapshots, setSnapshots] = useState(
    new Map<string, api.HerdrSnapshot>(),
  );
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const setSession = (name: string) => {
    setSelectedSession(name);
    setError("");
    setLoading(false);
  };
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  const generation = useRef(0);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void api
      .getHerdrInventory()
      .then((value) => {
        if (cancelled) return;
        setInventory(value);
      })
      .catch((error) => {
        if (!cancelled) setError(getErrorMessage(error, fallback));
      });
    return () => {
      cancelled = true;
    };
  }, [active, revision, fallback]);
  // Keep the foreground stream independent of slower sessions. Read the
  // others serially so opening a large inventory cannot flood the bridge.
  useEffect(() => {
    if (!active || !pollLocal || !inventory) return;
    const names = inventory.sessions
      .filter((item) => item.running)
      .map((item) => item.name);
    setSnapshots((previous) => {
      if ([...previous.keys()].every((name) => names.includes(name)))
        return previous;
      return new Map([...previous].filter(([name]) => names.includes(name)));
    });
    const others = names.filter((name) => name !== session);
    if (!others.length) return;
    let stopped = false;
    const follow = followHerdr({
      session,
      delay: () => 10000,
      read: async () => {
        const results = new Map<string, api.HerdrSnapshot>();
        for (const name of others) {
          if (stopped || document.visibilityState === "hidden") return;
          try {
            results.set(
              name,
              await api.getHerdrSnapshot(name, { sharePending: true }),
            );
          } catch {
            // A stopped or inaccessible session must not hide healthy peers.
          }
        }
        if (!stopped)
          setSnapshots((previous) => {
            const next = new Map(results);
            const current = previous.get(session);
            if (current) next.set(session, current);
            return next;
          });
      },
    });
    const wake = () => follow.refresh();
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      follow.stop();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [active, inventory, session, pollLocal]);
  useEffect(() => {
    if (!active || !running || !pollLocal) return;
    const token = ++generation.current;
    let stopped = false;
    const current = () => !stopped && generation.current === token;
    const follow = followHerdr({
      session,
      scope: coreSession ? LOCAL_SCOPE : undefined,
      // The timer covers what the stream does not report, such as branches.
      delay: () => (coreSession ? refreshDelay(session, 2000) : 5000),
      read: async (reason) => {
        const initial = reason === "requested";
        if (
          !initial &&
          (document.visibilityState === "hidden" ||
            (!coreSession && !document.hasFocus()))
        )
          return;
        setLoading(true);
        try {
          const value = await (initial
            ? api.getHerdrSnapshot(session)
            : api.getHerdrSnapshot(session, {
                sharePending: true,
                watched: reason === "pushed",
              }));
          if (current()) {
            setSnapshots((previous) => new Map(previous).set(session, value));
            setError("");
          }
        } catch (error) {
          if (current()) setError(getErrorMessage(error, fallback));
        } finally {
          if (current()) setLoading(false);
        }
      },
    });
    const wake = () => follow.refresh();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("project-git-changed", wake);
    return () => {
      stopped = true;
      follow.stop();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("project-git-changed", wake);
    };
  }, [active, session, running, coreSession, revision, fallback, pollLocal]);
  return {
    inventory,
    session,
    coreSession,
    coreMissing: coreInstalled === false,
    canSyncLegacy:
      (inventory?.core_installed ?? (inventory?.core && inventory.installed)) &&
      !!inventory?.legacy_tui,
    setSession,
    snapshots,
    snapshot: running ? (snapshots.get(session) ?? null) : null,
    error,
    loading,
    refresh,
  };
}
