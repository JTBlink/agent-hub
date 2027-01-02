import { audience } from "./rooms";
import type { Delivery, Message, Thread, Profile } from "./model";

export interface SessionTurn {
  contextUsage?: import("./ContextMeter").Usage;
  id: string;
  tag: string | null;
  at: number;
  body: string;
  progress: string;
  answer: string;
  status: "working" | "done" | "error" | "interrupted";
  finishedAt: number | null;
}
export type SessionSnapshot = {
  sessionId: string;
  cursor: string;
  live: boolean;
  turns: SessionTurn[] | null;
  status?: string;
};
export type TimelineRow = {
  message: Message;
  turn?: SessionTurn;
  terminal?: boolean;
};

export function timeline(
  thread: Thread | undefined,
  snapshot?: SessionSnapshot,
): TimelineRow[] {
  if (!thread && !snapshot) return [];
  const tags = new Map(
    (snapshot?.turns ?? [])
      .filter((turn) => turn.tag)
      .map((turn) => [turn.tag, turn]),
  );
  const rows: TimelineRow[] = (thread?.messages ?? []).map((message) => ({
    message,
    turn: tags.get(message.deliveries[0]?.turn ?? ""),
  }));
  // Tagged instructions are never echoed into the UI, even if the journal no longer has them.
  for (const turn of snapshot?.turns ?? []) {
    if (
      turn.tag ||
      !turn.body.trim() ||
      (thread?.handoffAt && turn.at < thread.handoffAt)
    )
      continue;
    rows.push({
      terminal: true,
      turn,
      message: {
        id: "tui-" + turn.id,
        at: turn.at,
        body: turn.body,
        deliveries: [],
      },
    });
  }
  return rows.sort((a, b) => a.message.at - b.message.at);
}

export function bindSession(
  threads: Thread[],
  row: Delivery,
  sessionId: string,
) {
  return threads.map((th) =>
    th.messages.some((m) => m.deliveries.includes(row))
      ? {
          ...th,
          messages: th.messages.map((m) => ({
            ...m,
            deliveries: m.deliveries.map((d) =>
              d === row && d.target && "local" in d.target
                ? { ...d, target: { ...d.target, sessionId: sessionId } }
                : d,
            ),
          })),
        }
      : th,
  );
}

export function quotedDraft(
  body: string,
  text: string,
  name?: string,
  team: Profile[] = [],
) {
  const excerpt =
    text
      .slice(0, 600)
      .split(/\r?\n/)
      .map((line) => "> " + line)
      .join("\n") + (text.length > 600 ? "…" : "");
  const address =
    name &&
    audience(body, { ids: team.map((p) => p.id), replyTo: "mentions" }, team)
      ?.length === 0
      ? "@" + name + " "
      : "";
  return excerpt + "\n\n" + address + body;
}

export function forkDraft(
  question: string,
  answer: string,
  t: import("./text").Text,
) {
  const [prompt, reply] = [
    t("forkQuestion") + " · " + question,
    t("forkAnswer") + " · " + answer,
  ].map((block) =>
    block
      .slice(0, 7401)
      .split(/\r?\n/)
      .map((line) => "> " + line)
      .join("\n"),
  );
  const excerpt = (text: string, size: number) =>
    text.length > size ? text.slice(0, size - 1) + "…" : text;
  const first = excerpt(prompt, 7398 - Math.min(3699, reply.length));
  return first + "\n\n" + excerpt(reply, 7398 - first.length) + "\n\n";
}
