import { invoke } from "@tauri-apps/api/core";
import type { Delivery } from "./model";
import { getErrorMessage } from "../../lib/error";
import type { Text } from "./text";

export type NativeState = {
  seq?: number;
  canAllow?: boolean;
  canLoad?: boolean;
  activity?: string;
  events?: {
    seq: number;
    kind: string;
    name?: string;
    output?: string;
    at: number;
  }[];
  status:
    | "waiting"
    | "working"
    | "permission"
    | "stopping"
    | "done"
    | "interrupted"
    | "error"
    | "unknown";
  answer?: string;
  error?: string;
  detail?: string;
  request?: string;
  session?: string;
  startedAt?: number;
  finishedAt?: number;
};
export const nativeRunning = (state: NativeState) =>
  ["waiting", "working", "permission", "stopping"].includes(state.status);

export function nativeControl(
  delivery: string,
  action: "read" | "stop" | "allow" | "deny",
  approval?: string,
  after?: number,
) {
  return invoke<NativeState>("agent_team_native", {
    delivery,
    action,
    approval,
    after,
  });
}
export async function startNative(
  row: Delivery,
  prompt: string,
  t: Text,
): Promise<Delivery> {
  try {
    const receipt = await invoke<NativeState>("agent_team_native", {
      delivery: row.id,
      action: "start",
      prompt,
    });
    if (!receipt?.status) return { ...row, state: "unknown" };
    return { ...row, state: "sent" };
  } catch (e) {
    return {
      ...row,
      state: "unknown",
      warning: getErrorMessage(e, t("unknown")),
    };
  }
}

export type Probe = {
  status:
    | "ready"
    | "auth"
    | "dependency"
    | "missing"
    | "timeout"
    | "terminal"
    | "unavailable";
  canLoad?: boolean;
};
export async function probeProvider(tool: Delivery["tool"]): Promise<Probe> {
  try {
    const value = await invoke<Probe>("agent_team_probe", { tool });
    if (value?.status) return value;
  } catch {
    /* A missing companion or closed transport is not a successful handshake. */
  }
  return { status: "unavailable" };
}
