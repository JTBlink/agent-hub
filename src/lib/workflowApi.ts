import { invoke } from "@tauri-apps/api/core";
import type {
  Book,
  AutomationTarget,
  Snapshot,
} from "../features/workflows/engine";
import type { AutomationRun } from "./tauri";

export function remoteAutomation<T>(
  source: string,
  target: string,
  request: object,
  binding?: string,
) {
  return invoke<T>("herdr_remote_automation", {
    source,
    target,
    request,
    ...(binding ? { binding } : {}),
  });
}

export const workflowApi = {
  cliPath: () => invoke<string>("workflow_cli_path"),
  reply: (id: string, value: unknown, error?: string) =>
    invoke<void>("workflow_canvas_reply", { id, value, error }),
  read: () => invoke<Snapshot | null>("workflow_read"),
  save: (revision: number, data: Book) =>
    invoke<number>("workflow_save", { revision, data }),
  dispatch: (revision: number, request: string) =>
    invoke<unknown>("workflow_dispatch", { revision, request }),
  evidence: (binding: AutomationTarget) =>
    invoke<{
      revision: number | null;
      last_run: string | null;
      last_result: string | null;
      status: string;
      history: AutomationRun[];
    }>("workflow_evidence", { binding }),
};
