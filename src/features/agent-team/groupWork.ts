import {
  generalChat,
  validBinding,
  type Book,
  type Room,
  type Thread,
  type ProjectRef,
} from "./model";
import { roomMembers } from "./rooms";
import { cachedReply } from "./replyStatus";
import type { Text } from "./text";

export type GroupSource = {
  roomId: string;
  roomName: string;
  threadId?: string;
  messageId?: string;
  requirementId?: string;
  seats?: string[];
};
export type Brief = {
  title: string;
  body: string;
  criteria: string;
  pending: string;
  projectId: string;
};
export type Requirement = Brief & {
  id: string;
  at: number;
  source: GroupSource;
};
export function discussion(thread?: Thread) {
  return thread?.messages.filter((m) => !m.terminalOnly) ?? [];
}
export function sourceOf(room: Room, thread?: Thread): GroupSource {
  return {
    roomId: room.id,
    roomName: room.name,
    threadId: thread?.id,
    messageId: discussion(thread).at(-1)?.id,
  };
}
export function sameDiscussion(a: GroupSource | undefined, b: GroupSource) {
  return (
    !!a &&
    !!b.messageId &&
    a.roomId === b.roomId &&
    a.threadId === b.threadId &&
    a.messageId === b.messageId
  );
}

export function eligibleMembers(book: Book, room: Room, project?: ProjectRef) {
  return !project || project.id === generalChat
    ? []
    : roomMembers(room.ids, book.people).filter((p) =>
        validBinding(p, project),
      );
}

export function checkOrigin(book: Book, source: GroupSource) {
  const room = book.rooms.find((r) => r.id === source.roomId);
  if (!room) return false;
  if (source.requirementId)
    return book.requirements?.some(
      (r) => r.id === source.requirementId && r.source.roomId === room.id,
    );
  if (!source.messageId) return true;
  const thread = book.threads.find(
    (th) => th.id === source.threadId && th.owner === source.roomId,
  );
  return (
    !!thread &&
    !book.runs.some((run) => run.thread === thread.id) &&
    sameDiscussion(source, sourceOf(room, thread))
  );
}

export function saveRequirement(book: Book, req: Requirement, t: Text): Book {
  if (
    !req.source.messageId ||
    !checkOrigin(book, req.source) ||
    book.requirements?.some((item) => sameDiscussion(item.source, req.source))
  )
    throw new Error(t("changed"));
  return { ...book, requirements: [req, ...(book.requirements ?? [])] };
}

export function discussionLines(
  thread: Thread,
  room: Room,
  answers: Map<string, string>,
) {
  return discussion(thread)
    .flatMap((m) => [
      { body: m.body, user: !m.from },
      ...m.deliveries
        .filter((d) => m.seats?.includes(room.seats[d.member]))
        .map((d) => ({
          body: d.answer || answers.get(d.id) || cachedReply(d)?.output || "",
          user: false,
        })),
    ])
    .flatMap(({ body, user }) =>
      body.split(/\n+/).map((s) => ({ body: s.trim(), user })),
    )
    .filter((l) => l.body);
}

// Only consider public replies from this topic. Never read terminal buffers or send
// a conversation to another model to prepare an editable draft.
export function summarize(
  thread: Thread,
  room: Room,
  answers: Map<string, string>,
  t: Text,
) {
  const lines = discussionLines(thread, room, answers);
  const criteria =
    /^(?:[-*]\s*)?(?:验收标准|驗收標準|验收条件|通过条件|acceptance criteria|success criteria)[:：\s]/i;
  const unknown =
    /待确认|待確認|尚未|还缺|未决定|未确定|没确定|pending|unresolved|[?？]$/i;
  const decision =
    /决定|敲定|最终|确定|结论|改为|就按|采用|取消|決定|最終|確定|結論|改為|採用|\b(decided|agreed|final decision)\b/i;
  const reversed = [...lines].reverse();
  const decisionLine = reversed.find(
    (l) =>
      !unknown.test(l.body) && !criteria.test(l.body) && decision.test(l.body),
  );
  const index = decisionLine ? lines.indexOf(decisionLine) : -1;
  const recent = lines.slice(Math.max(index, 0));
  const recentFirst = [...recent].reverse();
  const latest =
    (index >= 0
      ? lines[index]
      : reversed.find(
          (l) => l.user && !criteria.test(l.body) && !unknown.test(l.body),
        )) ?? lines.at(-1);
  const body = latest?.body ?? thread.title;
  const details = recent.filter(
    (l) =>
      /补充|还需|同时|另外|还要|已完成|已通过|已提交|補充|還需|同時|also |additionally/i.test(
        l.body,
      ) &&
      !unknown.test(l.body) &&
      !criteria.test(l.body),
  );
  const content = [...new Set([body, ...details.map((l) => l.body)])].join(
    "\n",
  );
  return {
    title: (
      body
        .replace(
          /^(?:最终方案|最终|结论|决定|改为|就按|敲定|最終|結論|決定|[:： ])+/,
          "",
        )
        .split(/[。！？\n]/)[0] || thread.title
    ).slice(0, 100),
    body: content.slice(0, 5600),
    criteria: (
      recentFirst
        .find((l) => criteria.test(l.body))
        ?.body.replace(criteria, "")
        .trim() ?? ""
    ).slice(0, 1500),
    pending: (
      recentFirst.find((l) => unknown.test(l.body))?.body ??
      (index < 0 ? t("unresolved") : "")
    ).slice(0, 500),
    projectId: thread.projectId === generalChat ? "" : thread.projectId,
    suggestion: reversed.find((l) =>
      /分给|交给|负责执行|分給|交給|負責執行|assign to|responsible/i.test(
        l.body,
      ),
    )?.body,
  };
}
