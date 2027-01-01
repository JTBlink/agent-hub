import i18n from "i18next";
import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import { getErrorMessage } from "../../lib/error";
import { firstBook, leaderId, type Book } from "./model";

type RecordData = { revision: number; data: Book };
type View = {
  generation?: number;
  record?: RecordData;
  error?: string;
  busy?: boolean;
};
function checked(record: RecordData) {
  const b = record.data;
  if (
    !Number.isSafeInteger(record.revision) ||
    b?.version !== 1 ||
    !Array.isArray(b.people) ||
    !b.people.some((p) => p.id === leaderId && p.team) ||
    !b.people.every((p) => Array.isArray(p.links) && Array.isArray(p.skills)) ||
    ![b.threads, b.rooms, b.runs].every(Array.isArray)
  )
    throw new Error(i18n.t("agentTeam.workspaceInvalid"));
  return record;
}
export function journal() {
  let state: View = {};
  const listeners = new Set<() => void>();
  const publish = (value: View) => {
    state = value;
    listeners.forEach((f) => f());
  };
  const fail = (e: unknown) =>
    publish({
      ...state,
      busy: false,
      error: getErrorMessage(e, i18n.t("agentTeam.workspaceUnavailable")),
    });
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => state,
    async load(role: string) {
      if (state.busy) return;
      publish({ ...state, busy: true });
      try {
        const result = await invoke<RecordData | null>("agent_team_read");
        publish({
          generation: (state.generation ?? 0) + 1,
          record: result
            ? checked(result)
            : { revision: 0, data: firstBook(role) },
        });
      } catch (e) {
        fail(e);
      }
    },
    async change(edit: (book: Book) => Book) {
      if (!state.record || state.busy || state.error)
        throw new Error("Workspace is busy");
      const { revision, data } = state.record;
      const next = edit(data);
      publish({ ...state, busy: true });
      try {
        const saved = await invoke<number>("agent_team_save", {
          revision,
          data: next,
        });
        publish({
          generation: state.generation,
          record: { revision: saved, data: next },
        });
      } catch (e) {
        fail(e);
        throw e;
      }
    },
    async perform<T>(operation: () => Promise<T>) {
      if (!state.record || state.busy || state.error)
        throw new Error("Workspace is busy");
      publish({ ...state, busy: true });
      try {
        return await operation();
      } finally {
        publish({ ...state, busy: false });
      }
    },
  };
}
export const workspace = journal();
export const useBook = () =>
  useSyncExternalStore(workspace.subscribe, workspace.get);
