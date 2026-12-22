import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../lib/error";
import {
  loadTerminalToolbar,
  readToolbarWithRetry,
  saveTerminalToolbar,
  type ToolbarPreferences,
  type ToolbarSnapshot,
} from "../lib/terminalToolbar";

const savedEvent = new EventTarget();

export function useTerminalToolbarSettings() {
  const [snapshot, setSnapshot] = useState<ToolbarSnapshot>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    try {
      const value = await readToolbarWithRetry(
        loadTerminalToolbar,
        () => request === generation.current,
      );
      if (request === generation.current) {
        setSnapshot(value);
        setError("");
      }
    } catch (reason) {
      if (request === generation.current)
        setError(getErrorMessage(reason, String(reason)));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const invalidate = () => {
      ++generation.current;
    };
    const refresh = () => void reload();
    savedEvent.addEventListener("saved", refresh);
    const subscriptions = ["app-files-changed", "backup-auto-completed"].map(
      (event) => listen(event, refresh).catch(() => () => {}),
    );
    refresh();
    return () => {
      invalidate();
      savedEvent.removeEventListener("saved", refresh);
      for (const subscription of subscriptions)
        void subscription.then((dispose) => dispose());
    };
  }, [reload]);

  const save = async (document: ToolbarPreferences, revision: string) => {
    const saved = await saveTerminalToolbar(document, revision);
    ++generation.current;
    setSnapshot(saved);
    setError("");
    savedEvent.dispatchEvent(new Event("saved"));
  };

  return { snapshot, loading, error, reload, save };
}
