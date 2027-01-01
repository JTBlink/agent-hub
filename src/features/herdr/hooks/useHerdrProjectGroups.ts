import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadProjectGroups, saveProjectGroups } from "../lib/projectGroupApi";
import {
  reconcileGroups,
  type Catalog,
  type ProjectGroup,
  type GroupSnapshot,
} from "../lib/herdrProjectGroups";

export function useHerdrProjectGroups(session: string, catalog: Catalog) {
  const [state, setState] = useState<GroupSnapshot>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const generation = useRef(0);
  const busy = useRef(false);
  const attempted = useRef("");
  const refresh = useCallback(async () => {
    if (busy.current) return;
    const request = ++generation.current;
    try {
      const next = await loadProjectGroups(session);
      if (request !== generation.current) return;
      setLoadError(false);
      setState(next);
    } catch {
      if (request === generation.current) setLoadError(true);
    }
  }, [session]);
  useEffect(() => {
    const invalidate = () => {
      ++generation.current;
    };
    const events = [
      "project-groups-changed",
      "backup-auto-completed",
      "app-files-changed",
    ].map((name) => listen(name, () => void refresh()).catch(() => () => {}));
    void refresh();
    return () => {
      invalidate();
      for (const event of events) void event.then((stop) => stop());
    };
  }, [refresh]);

  const save = useCallback(
    async (groups: ProjectGroup[]) => {
      if (!state || busy.current) return false;
      busy.current = true;
      const request = ++generation.current;
      setSaving(true);
      setFailed(false);
      try {
        const saved = await saveProjectGroups(session, { ...state, groups });
        if (request === generation.current) setState(saved);
        return true;
      } catch {
        if (request === generation.current) setFailed(true);
        return false;
      } finally {
        busy.current = false;
        if (request === generation.current) setSaving(false);
      }
    },
    [session, state],
  );
  const groups = state && reconcileGroups(state.groups, catalog);
  useEffect(() => {
    if (
      !groups ||
      !state ||
      saving ||
      loadError ||
      (!state.legacy && state.groups === groups)
    )
      return;
    const signature = state.revision + JSON.stringify(groups);
    if (attempted.current === signature) return;
    attempted.current = signature;
    void save(groups);
  }, [groups, state, save, saving, loadError]);
  return {
    groups,
    saving,
    failed,
    loadError,
    save,
    revision: state?.revision,
    cli: state?.cli,
    retry: () => {
      attempted.current = "";
      setFailed(false);
      void refresh();
    },
    clearError: () => setFailed(false),
  };
}
