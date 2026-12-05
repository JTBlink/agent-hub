import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import * as api from "../api";
import { getErrorMessage } from "../../../lib/error";
import type { PaneControl } from "../../../components/terminal/TerminalPane";

export function useHerdrShortcut(
  current: () => PaneControl | null,
  enabled = true,
) {
  const { t } = useTranslation();
  const target = useRef(current);
  useLayoutEffect(() => {
    target.current = current;
  }, [current]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [notice, setNotice] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState<boolean>();
  const [update, setUpdate] = useState<api.HerdrUpdate | null>(null);
  const checkRevision = useRef(0);
  const check = useCallback(() => {
    const revision = ++checkRevision.current;
    void api
      .checkHerdrUpdate()
      .then((value) => {
        if (revision === checkRevision.current) setUpdate(value);
      })
      .catch(() => {
        // Optional background checks do not interrupt terminal use.
      });
  }, []);
  useEffect(() => {
    setSidebarOpen(undefined);
    if (!enabled) return;
    check();
  }, [enabled, check]);
  const upgrade = async () => {
    if (inFlight.current) return;
    if (!update?.managed) {
      setNotice(t("terminal.herdrExternalUpdate"));
      return;
    }
    inFlight.current = true;
    checkRevision.current += 1;
    setBusy(true);
    setNotice(t("terminal.herdrUpdating"));
    try {
      await api.updateHerdr();
      setUpdate(null);
      setNotice(t("terminal.herdrUpdated"));
    } catch (error) {
      setNotice(getErrorMessage(error, t("common.error")));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const toggleSidebar = async () => {
    if (inFlight.current) return;
    const pane = target.current();
    if (!pane) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const state = await api.terminalLaunchState(pane.sessionId);
      if (target.current() !== pane) return;
      if (!state.herdr_active) {
        setNotice(t("terminal.herdrNotRunning"));
        return;
      }
      // Herdr's default prefix+b toggles its own sidebar, not AgentHub's.
      // One PTY write keeps the chord together and never executes a command.
      await api.writeTerminal(pane.sessionId, "\u0002b");
      setNotice("");
      setSidebarOpen((value) => !value);
      if (target.current() === pane) pane.focus();
    } catch (error) {
      setNotice(getErrorMessage(error, t("common.error")));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return { busy, notice, update, upgrade, toggleSidebar, sidebarOpen };
}
