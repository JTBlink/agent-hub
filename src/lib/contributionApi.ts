import { invoke } from "@tauri-apps/api/core";
import type { Report, Schedule } from "../features/contributions/report";
import type { TaskProvider } from "./taskBrowserApi";

export const getContributionReport = (
  provider: TaskProvider,
  requestId: string,
  schedule?: Schedule,
) => invoke<Report>("contribution_report", { provider, requestId, schedule });

export const cancelContributionReport = (requestId: string) =>
  invoke<void>("cancel_contribution_report", { requestId });
