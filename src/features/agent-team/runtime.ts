import { matchesProvider, provider } from "./providers";
import { invoke } from "@tauri-apps/api/core";
import {
  herdrDirectoryKey,
  sameHerdrPane,
  herdrTarget,
} from "../../integrations/herdr/contracts";
import { sendAgentSidebarRequest } from "../../lib/agentSidebarLaunch";
import { getErrorMessage } from "../../lib/error";
import {
  DEFAULT_HERDR_SESSION as session,
  lookupHerdrPane,
  runHerdrAction,
} from "@app/herdr";
import {
  listMachines,
  previewRemoteAgent,
  remoteSnapshot,
  sendRemote,
  spawnRemote,
  type HerdrTarget,
  type MachineRef,
  type PaneRef,
} from "@app/herdr";
import {
  generalChat,
  matchesMachine,
  type Connection,
  type Delivery,
  type ProjectRef,
} from "./model";
import type { Text } from "./text";

async function connected(ref: MachineRef, t: Text) {
  const found = (await listMachines(session)).filter((m) =>
    matchesMachine(m, ref),
  );
  if (found.length !== 1 || found[0].state !== "connected")
    throw new Error(t("offline"));
  const { name, id, session: peer } = found[0];
  return { name, id, session: peer };
}
class MissingPane extends Error {}
async function paneAt(
  machine: MachineRef,
  ref: Omit<PaneRef, "identity"> & { identity?: string },
  path: string,
  t: Text,
) {
  const snapshot = await remoteSnapshot(session, machine, {
    space: ref.space,
    tab: ref.tab,
    pane: ref.address,
  });
  const space = snapshot.spaces.find((s) => s.id === ref.space);
  const pane = space?.tabs
    .find((tab) => tab.id === ref.tab)
    ?.panes.find((p) => p.address === ref.address);
  if (!pane) throw new MissingPane(t("remoteEnded"));
  if (
    space?.folder !== path ||
    !pane?.identity ||
    (ref.identity && pane.identity !== ref.identity)
  )
    throw new Error(t("changed"));
  return pane;
}
export async function checkedLocal(
  target: Extract<Connection, { local: unknown }>["local"],
  row: Delivery,
  t: Text,
  attaching = false,
  expected?: string,
) {
  const result = await lookupHerdrPane(target.target);
  const { pane } = result;
  if (
    !result.core ||
    !sameHerdrPane(target.target, pane) ||
    (pane.agent && !matchesProvider(row.tool, pane.agent)) ||
    (target.target.agent_session &&
      JSON.stringify(pane.agent_session) !==
        JSON.stringify(target.target.agent_session)) ||
    herdrDirectoryKey(pane.cwd) !== herdrDirectoryKey(row.path)
  )
    throw new Error(t("changed"));
  const pinned =
    expected ??
    (row.target && "local" in row.target ? row.target.sessionId : undefined);
  if (pinned) {
    const session = pane.agent_session as {
      kind?: string;
      value?: string;
    } | null;
    if (session?.kind === "id" && session.value !== pinned)
      throw new Error(t("changed"));
  }
  if (!attaching && (!pane.agent_session || !pane.agent))
    throw new Error(t("notReady"));
  return pane;
}
export async function deliver(
  row: Delivery,
  project: ProjectRef,
  spaceId: string | undefined,
  prompt: string,
  previous: Connection | undefined,
  t: Text,
  direct = false,
): Promise<Delivery> {
  let started = false;
  try {
    if (!row.machine) {
      const general = project.id === generalChat;
      const projectId = general ? "agent-home:" + row.member : project.id;
      if (previous && !("local" in previous)) throw new Error(t("changed"));
      if (previous) {
        if (previous.local.project_id !== projectId)
          throw new Error(t("changed"));
        if (general) row = { ...row, path: previous.local.path };
        await checkedLocal(previous.local, row, t, false, previous.sessionId);
      }
      if (direct && previous && prompt) {
        started = true;
        const target = await invoke<HerdrTarget>("agent_team_continue", {
          delivery: row.id,
          prompt,
        });
        if (!target || !sameHerdrPane(target, previous.local.target))
          return { ...row, state: "unknown" };
        return {
          ...row,
          state: "sent",
          target: { ...previous, local: { ...previous.local, target } },
        };
      }
      const result = await sendAgentSidebarRequest({
        title: row.name,
        target: {
          key: row.id,
          projectId,
          path: row.path,
          agent: row.tool,
        },
        prompt,
        requireExistingConversation: !!previous,
        conversation: previous
          ? { attachment: previous.local, warning: null }
          : undefined,
        coreRequired: t("coreRequired"),
        conversationUnavailable: t("changed"),
        conversationNotReady: () => t("notReady"),
        unconfirmed: t("unknown"),
        launchSettingsBusy: t("busy"),
      });
      if (!result) return { ...row, state: "unknown" };
      const target = result.attachment.target;
      const valid =
        !result.warning &&
        // Core can acknowledge the new terminal before the agent reports its first status.
        !!target.terminal_id &&
        result.attachment.project_id === projectId &&
        (general && !previous
          ? !!result.attachment.path
          : herdrDirectoryKey(result.attachment.path) ===
            herdrDirectoryKey(row.path));
      return {
        ...row,
        path: valid ? result.attachment.path : row.path,
        state: result.warning || !valid ? "unknown" : "sent",
        warning: result.warning ?? undefined,
        target: valid
          ? {
              local: result.attachment,
              sessionId: previous?.sessionId,
            }
          : undefined,
      };
    }
    const machine = await connected(row.machine, t);
    if (previous) {
      if (
        !("machine" in previous) ||
        !matchesMachine(previous.machine, machine) ||
        previous.pane.space !== spaceId
      )
        throw new Error(t("changed"));
      const pane = await paneAt(machine, previous.pane, row.path, t);
      if (
        !matchesProvider(row.tool, pane.app) ||
        pane.attention_kind ||
        !["idle", "done"].includes(pane.status ?? "")
      )
        throw new Error(t("notReady"));
      started = true;
      const ok = await sendRemote(session, machine, pane, "prompt", prompt);
      return { ...row, target: previous, state: ok ? "sent" : "unknown" };
    }
    if (!spaceId) throw new Error(t("changed"));
    const destination = { placement: "tab" as const, space: spaceId };
    const selection = { agent: row.tool, ...(prompt ? { prompt } : {}) };
    const preview = await previewRemoteAgent(
      session,
      machine,
      destination,
      selection,
    );
    if (preview.directory !== row.path) throw new Error(t("changed"));
    started = true;
    const result = await spawnRemote(
      session,
      machine,
      { token: row.id, destination, agent: { ...preview, selection } },
      false,
    );
    if (result.status === "uncertain")
      return { ...row, state: "unknown", warning: result.message };
    const { space, tab, address } = result;
    const pane = await paneAt(machine, { space, tab, address }, row.path, t);
    return {
      ...row,
      target: {
        machine,
        pane: { space, tab, address, identity: pane.identity },
      },
      state: result.warning ? "unknown" : "sent",
      warning: result.warning,
    };
  } catch (e) {
    return {
      ...row,
      state: started ? "unknown" : "failed",
      warning: getErrorMessage(e, t("failed")),
    };
  }
}
export async function liveStatus(row: Delivery, t: Text) {
  if (!row.target || !("local" in row.target)) return null;
  const pane = await checkedLocal(row.target.local, row, t);
  return pane.attention_kind ?? pane.display_status ?? pane.agent_status;
}
export async function remoteReply(row: Delivery, t: Text) {
  try {
    const reply = await invoke<
      | string
      | null
      | {
          closed: boolean;
          answer: string | null;
          contextUsage?: import("./ContextMeter").Usage;
        }
    >("agent_team_reply", {
      delivery: row.id,
    });
    if (!reply) return;
    const output = typeof reply === "string" ? reply : (reply.answer ?? "");
    return {
      status: "done",
      output,
      structured: !!output,
      closed: typeof reply !== "string" && reply.closed,
      contextUsage: typeof reply === "string" ? undefined : reply.contextUsage,
    };
  } catch {
    throw new Error(t("remoteReplyFailed"));
  }
}

export async function readOutput(
  row: Delivery,
  t: Text,
  includeScreen = true,
): Promise<import("./replyStatus").Reading> {
  const target = row.target;
  if (!target) throw new Error(t("unknown"));
  if ("local" in target) {
    const pane = await checkedLocal(target.local, row, t);
    const status =
      pane.attention_kind ?? pane.display_status ?? pane.agent_status;
    const answer =
      row.turn && provider(row.tool).history
        ? await invoke<string | null>("agent_team_reply", {
            delivery: row.id,
          }).catch(() => null)
        : null;
    if (answer) return { status, output: answer, structured: true };
    if (!includeScreen) return { status, output: "" };
    const result = await runHerdrAction(
      herdrTarget(target.local.target.session, pane),
      "read",
    );
    return { status, output: result.output ?? "" };
  }
  const machine = await connected(target.machine, t);
  let pane;
  try {
    pane = await paneAt(machine, target.pane, row.path, t);
  } catch (error) {
    if (!(error instanceof MissingPane) || !provider(row.tool).history)
      throw error;
    // A former tab may be absent from the live layout. Never read its screen or reattach it.
    const saved = await remoteReply(row, t);
    if (!saved?.closed) throw error;
    return saved;
  }
  if (!pane.app) throw new Error(t("notReady"));
  if (!matchesProvider(row.tool, pane.app)) throw new Error(t("changed"));
  const status = pane.attention_kind ?? pane.display_status ?? pane.status;
  // The paired CLI verifies the journaled terminal and reads only the matching public turn.
  if (
    provider(row.tool).history &&
    (includeScreen || status === "idle" || status === "done" || !status)
  ) {
    const reply = await remoteReply(row, t).catch((error) => {
      if (!includeScreen) throw error;
      return null;
    });
    if (reply) return { ...reply, status: reply.closed ? "done" : status };
  }
  if (!includeScreen) return { status, output: "" };
  const output = await invoke<string>("herdr_remote_read", {
    session,
    machine,
    pane: target.pane,
  });
  return { status, output };
}

export async function verifyViewer(row: Delivery, t: Text) {
  const target = row.target;
  if (!target || row.state !== "sent") throw new Error(t("unknown"));
  if ("local" in target) {
    if (
      row.machine ||
      !target.local.target.terminal_id ||
      !target.local.target.pane_id.startsWith("hc:")
    )
      throw new Error(t("changed"));
    await checkedLocal(target.local, row, t, true);
  } else {
    if (!row.machine || !matchesMachine(row.machine, target.machine))
      throw new Error(t("changed"));
    const machine = await connected(target.machine, t);
    const pane = await paneAt(machine, target.pane, row.path, t);
    if (pane.app && !matchesProvider(row.tool, pane.app))
      throw new Error(t("changed"));
  }
  return target;
}
