import { invoke } from "@tauri-apps/api/core";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import type { Report, RepositoryScope, SyncSettings } from "./report";

export type RepositoryOutcome = "synced" | "unchanged" | "idle" | "failed";

export type RepositoryProgress = {
  name: string;
  outcome: RepositoryOutcome;
  commits: number | null;
  requests: number | null;
  failure: string | null;
};

type DiscoveredRepository = {
  id: number;
  name: string;
  description?: string | null;
};
export type RepositoryChoices = {
  host: string;
  members: DiscoveredRepository[];
  others: DiscoveredRepository[];
  failure: string | null;
};
export const repositoryChoices = (provider: TaskProvider) =>
  invoke<RepositoryChoices[]>("contribution_repository_choices", { provider });

export type Inventories = Record<string, DiscoveredRepository[]>;

export type ContributionProgress =
  | { stage: "waiting" }
  | { stage: "discovering" | "finalizing"; host: string }
  | {
      stage: "scanning";
      host: string;
      inventory?: DiscoveredRepository[];
      completed: number;
      total: number;
      active: string[];
      finished: RepositoryProgress[];
    };

/** A running sync as the backend holds it; `finished` is the whole list for the current host. */
export type SyncSnapshot = {
  scope?: RepositoryScope;
  sequence: number;
  started_at: number;
  scan_started_at: number | null;
  progress: ContributionProgress | null;
  inventories?: Inventories;
  finished: RepositoryProgress[];
};

export type ContributionState = {
  scope?: RepositoryScope;
  sequence: number;
  report: Report | null;
  sync: SyncSnapshot | null;
  failed: boolean;
  synced_at: number | null;
};

/** `sequence` orders every change of one platform, so late or repeated events can be dropped. */
export type ContributionSyncEvent = {
  provider: TaskProvider;
  sequence: number;
} & (
  | { kind: "started"; started_at: number; scope?: RepositoryScope }
  | { kind: "progress"; progress: ContributionProgress }
  | { kind: "finished"; failed: boolean }
);

export const contributionSyncEvent = "contribution-sync";

/** Tell the backend the page opened: it returns what to show now and syncs when stale. */
export const openContributions = (provider: TaskProvider) =>
  invoke<ContributionState>("contribution_open", { provider });

/** Read the latest report and any running sync without contacting the platform. */
export const getContributionState = (provider: TaskProvider) =>
  invoke<ContributionState>("contribution_state", { provider });

/** Start a sync that keeps running after the page closes, or join the running one. */
export const startContributionSync = (
  provider: TaskProvider,
  restart: boolean,
  scope?: RepositoryScope,
) => invoke<SyncSnapshot>("contribution_sync", { provider, restart, scope });

export const getContributionSyncSettings = (provider: TaskProvider) =>
  invoke<SyncSettings>("contribution_sync_settings", { provider });

export const saveContributionSyncSettings = (
  provider: TaskProvider,
  settings: SyncSettings,
) => invoke<void>("save_contribution_sync_settings", { provider, settings });
