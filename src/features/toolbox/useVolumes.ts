import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../../lib/error";
import { readVolumes } from "./volumeApi";
export function useVolumes() {
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof readVolumes>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    const id = ++generation.current;
    setBusy(true);
    try {
      const result = await readVolumes();
      if (generation.current === id) {
        setStatus(result);
        setError("");
      }
    } catch (e) {
      if (generation.current === id) setError(getErrorMessage(e, String(e)));
    } finally {
      if (generation.current === id) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const invalidate = () => {
      ++generation.current;
    };
    const reload = () => void refresh();
    const subs = ["app-files-changed", "backup-auto-completed"].map((event) =>
      listen(event, reload).catch(() => () => {}),
    );
    window.addEventListener("focus", reload);
    reload();
    return () => {
      invalidate();
      window.removeEventListener("focus", reload);
      for (const sub of subs) void sub.then((dispose) => dispose());
    };
  }, [refresh]);
  async function change(save: () => Promise<void>): Promise<false | void> {
    if (pending.current) return false;
    pending.current = true;
    const id = ++generation.current;
    setBusy(true);
    setError("");
    try {
      await save();
    } catch (e) {
      if (id === generation.current) {
        setError(getErrorMessage(e, String(e)));
        setBusy(false);
      }
      return false;
    } finally {
      pending.current = false;
    }
    if (id === generation.current) await refresh();
  }
  return { status, busy, error, refresh, change };
}
