import { leaderId, type Book, type Thread } from "./model";
export function messageIndex(book: Book) {
  const tasks = new Set(book.runs.map((r) => r.thread));
  const latest = new Map<string, Thread>();
  // The journal prepends a thread on every send. Task instructions stay in the task record.
  for (const thread of book.threads) {
    if (!tasks.has(thread.id) && !latest.has(thread.owner))
      latest.set(thread.owner, thread);
  }
  return latest;
}

export function initialMessage(book: Book, params: URLSearchParams) {
  if (params.has("newGroup")) return { screen: "newRoom" as const };
  const chat = { screen: "chat" as const };
  const room = book.rooms.find((r) => r.id === params.get("room"));
  if (room) return { ...chat, room: room.id };
  const person = book.people.find((p) => p.id === params.get("member"));
  if (person) {
    const thread = book.threads.find(
      (th) =>
        th.owner === person.id &&
        th.id === params.get("thread") &&
        !book.runs.some((r) => r.thread === th.id),
    );
    return { ...chat, member: person.id, thread: thread?.id };
  }
  const owner = messageIndex(book).keys().next().value;
  return owner && book.rooms.some((r) => r.id === owner)
    ? { ...chat, room: owner }
    : { ...chat, member: owner ?? leaderId };
}

// Draft content stays in this window and never goes to the task journal until submitted.
type Draft = {
  body: string;
  thread: string;
  scope: string;
  options: import("./model").Options;
};
const drafts = new Map<string, Draft>();
export function recallDraft(owner: string, book: Book, threadId?: string) {
  const draft = drafts.get(owner);
  if (!draft || (threadId && draft.thread !== threadId)) return;
  if (
    draft.thread &&
    !book.threads.some((th) => th.id === draft.thread && th.owner === owner)
  )
    return;
  return draft;
}
export function keepDraft(owner: string, draft?: Draft) {
  if (!draft?.body) drafts.delete(owner);
  else drafts.set(owner, draft);
}
