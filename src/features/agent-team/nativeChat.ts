import { invoke } from "@tauri-apps/api/core";
import type { Delivery, Thread } from "./model";
import { getErrorMessage } from "../../lib/error";
import type { Text } from "./text";

export type NativeState = {
  contextUsage?: import("./ContextMeter").Usage;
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
  images?: string[],
): Promise<Delivery> {
  try {
    const receipt = await invoke<NativeState>("agent_team_native", {
      delivery: row.id,
      action: "start",
      prompt: images?.length ? { text: prompt, images } : prompt,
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
  inlineImages?: boolean;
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
export async function probeProvider(
  tool: Delivery["tool"],
  machine?: Delivery["machine"],
): Promise<Probe> {
  try {
    const value = await invoke<Probe>("agent_team_probe", { tool, machine });
    if (value?.status) return value;
  } catch {
    /* A missing companion or closed transport is not a successful handshake. */
  }
  return { status: "unavailable" };
}

export async function transferToTerminal(thread: Thread, row: Delivery) {
  const { workspace } = await import("./store");

  const receipt = await invoke<{
    handoffAt: number;
    handoff: import("../../integrations/herdr/contracts").HerdrTarget;
    session: string;
    cwd: string;
  }>("agent_team_native", { action: "handoff", delivery: row.id });
  if (!receipt.handoff?.terminal_id || !receipt.session || !receipt.cwd)
    throw new Error("Unconfirmed terminal handoff");
  const project_id =
    thread.projectId === "agent-chat"
      ? "agent-home:" + row.member
      : thread.projectId;
  await workspace.change((book) => {
    if (!book.threads.includes(thread))
      throw new Error("Chat changed during transfer");
    return {
      ...book,
      threads: book.threads.map((th) =>
        th !== thread
          ? th
          : {
              ...th,
              native: false,
              handoffAt: receipt.handoffAt,
              messages: th.messages.map((m) => ({
                ...m,
                deliveries: m.deliveries.map((d) =>
                  d !== row
                    ? d
                    : {
                        ...d,
                        path: receipt.cwd,
                        target: {
                          sessionId: receipt.session,
                          local: {
                            target: receipt.handoff,
                            project_id,
                            path: receipt.cwd,
                            title: row.name,
                          },
                        },
                      },
                ),
              })),
            },
      ),
    };
  });
}
