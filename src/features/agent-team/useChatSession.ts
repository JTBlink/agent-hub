import { provider } from "./providers";
import { onHerdrChange } from "@app/herdr";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { readPaneSession } from "../../lib/terminalApi";
import { bindSession, type SessionSnapshot } from "./sessionTimeline";
import type { Delivery } from "./model";
import { workspace } from "./store";
import { liveStatus } from "./runtime";
import { useText } from "./text";

// One subscription per visible direct chat, regardless of transcript length.
// The window owns only the reader. Detaching it has no effect on the HC session.
export function useChatSession(
  row: Delivery | undefined,
  visible: boolean,
  client?: string,
) {
  const t = useText();
  const [snapshot, update] = useState<{
    key: string;
    value: SessionSnapshot;
  }>();
  const target = row?.target;
  const local =
    target && "local" in target && row && provider(row.tool).history
      ? target
      : undefined;
  const key =
    local &&
    JSON.stringify([
      client,
      local.local.target.session,
      local.local.target.pane_id,
      local.local.target.terminal_id,
    ]);
  useEffect(() => {
    if (!row || !key || !local || !visible || row.state !== "sent") return;
    let closed = false;
    let reading = false;
    let timer: number | undefined;
    let cursor: string | undefined;
    let last: SessionSnapshot | undefined;
    const resetViewer = () => {
      if (!client || closed) return;
      last = undefined;
      cursor = undefined;
      update(undefined);
    };
    const sync = async () => {
      if (closed || document.hidden || reading) return;
      reading = true;
      window.clearTimeout(timer);
      let delay = 6500;
      try {
        const next = client
          ? await readPaneSession(client, row.tool, cursor)
          : await invoke<SessionSnapshot | null>("agent_team_session", {
              delivery: row.id,
              cursor,
            });
        if (!next) resetViewer();
        if (
          closed ||
          !next ||
          (local.sessionId && next.sessionId !== local.sessionId)
        )
          return;
        const status = next.live
          ? await liveStatus(row, t).catch(() => null)
          : null;
        if (closed) return;
        if (
          !client &&
          !local.sessionId &&
          next.live &&
          !workspace.get().busy &&
          !workspace.get().error
        ) {
          const current = workspace.get().record?.data.threads;
          if (
            current?.some((th) =>
              th.messages.some((m) => m.deliveries.includes(row)),
            )
          ) {
            await workspace.change((b) => ({
              ...b,
              threads: bindSession(b.threads, row, next.sessionId),
            }));
          }
        }
        if (closed) return;
        const turns = next.turns ?? last?.turns ?? [];
        const state = { ...next, turns, status: status ?? undefined };
        if (
          last?.cursor !== state.cursor ||
          last?.live !== state.live ||
          last?.status !== state.status
        )
          update({ key, value: state });
        cursor = state.cursor;
        last = state;
        if (
          state.live &&
          (status === "working" ||
            turns.at(-1)?.status === "working" ||
            (row.turn && !turns.some((turn) => turn.tag === row.turn)))
        )
          delay = 1400;
      } catch {
        resetViewer();
        // The per-delivery reader can still show its verified answer or a manual terminal view.
      } finally {
        reading = false;
        if (!closed && !document.hidden) timer = window.setTimeout(sync, delay);
      }
    };
    let eventTimer: number | undefined;
    const stop = onHerdrChange(local.local.target.session, "", () => {
      if (eventTimer !== undefined) return;
      eventTimer = window.setTimeout(() => {
        eventTimer = undefined;
        void sync();
      }, 250);
    });
    void sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    return () => {
      closed = true;
      stop();
      window.clearTimeout(eventTimer);
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
    };
  }, [row, local, key, visible, t, client]);
  return key && key === snapshot?.key ? snapshot.value : undefined;
}
