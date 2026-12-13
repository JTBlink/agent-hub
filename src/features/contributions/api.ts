import { Channel, invoke } from "@tauri-apps/api/core";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import type { Report, SyncSettings } from "./report";

export type RepositoryOutcome = "synced" | "unchanged" | "idle" | "failed";

export type RepositoryProgress = {
  name: string;
  outcome: RepositoryOutcome;
  commits: number | null;
  requests: number | null;
  failure: string | null;
};

export type ContributionProgress =
  | { stage: "waiting" }
  | { stage: "discovering" | "finalizing"; host: string }
  | {
      stage: "scanning";
      host: string;
      completed: number;
      total: number;
      active: string[];
      finished: RepositoryProgress[];
    };

export const getContributionReport = (
  provider: TaskProvider,
  requestId: string,
  onProgress: (progress: ContributionProgress) => void,
) =>
  invoke<Report>("contribution_report", {
    provider,
    requestId,
    progress: new Channel(onProgress),
  });

export const cancelContributionReport = (requestId: string) =>
  invoke<void>("cancel_contribution_report", { requestId });

export const getContributionSyncSettings = (provider: TaskProvider) =>
  invoke<SyncSettings>("contribution_sync_settings", { provider });

export const saveContributionSyncSettings = (
  provider: TaskProvider,
  settings: SyncSettings,
) => invoke<void>("save_contribution_sync_settings", { provider, settings });
