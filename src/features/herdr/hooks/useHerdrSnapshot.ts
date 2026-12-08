import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../api";
import { DEFAULT_HERDR_SESSION } from "../lib/herdrControlApi";
import { getErrorMessage } from "../../../lib/error";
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
  const [data, setData] = useState<{
    session: string;
    value: api.HerdrSnapshot;
  } | null>(null);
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
  useEffect(() => {
    if (!active || !running || !pollLocal) return;
    const token = ++generation.current;
    let stopped = false,
      pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (initial = false) => {
      if (
        pending ||
        stopped ||
        (!initial &&
          (document.visibilityState === "hidden" ||
            (!coreSession && !document.hasFocus())))
      )
        return;
      pending = true;
      setLoading(true);
      try {
        const value = await (initial
          ? api.getHerdrSnapshot(session)
          : api.getHerdrSnapshot(session, { sharePending: true }));
        if (!stopped && generation.current === token) {
          setData({ session, value });
          setError("");
        }
      } catch (error) {
        if (!stopped && generation.current === token)
          setError(getErrorMessage(error, fallback));
      } finally {
        pending = false;
        if (!stopped && generation.current === token) {
          setLoading(false);
          timer = setTimeout(() => void poll(), coreSession ? 2000 : 5000);
        }
      }
    };
    const wake = () => {
      if (timer) clearTimeout(timer);
      void poll();
    };
    void poll(true);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("project-git-changed", wake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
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
    snapshot: running && data?.session === session ? data.value : null,
    error,
    loading,
    refresh,
  };
}
