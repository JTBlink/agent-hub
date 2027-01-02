import { lastChatOwner } from "./chatWorkspace";
import { leaderId, type Book, type Thread } from "./model";
export function chatThreads(book: Book) {
  const tasks = new Set(book.runs.map((r) => r.thread));
  return book.threads.filter((th) => !tasks.has(th.id));
}
export function messageIndex(book: Book) {
  const latest = new Map<string, Thread>();
  // The journal prepends a thread on every send. Task instructions stay in the task record.
  for (const thread of chatThreads(book)) {
    if (!latest.has(thread.owner)) latest.set(thread.owner, thread);
  }
  return latest;
}

export function initialMessage(book: Book, params: URLSearchParams) {
  if (params.has("newGroup")) return { screen: "newRoom" as const };
  const chat = { screen: "chat" as const };
  const room = book.rooms.find((r) => r.id === params.get("room"));
  const person = book.people.find((p) => p.id === params.get("member"));
  if (room || person) {
    const id = params.get("thread");
    const thread =
      id === ""
        ? ""
        : chatThreads(book).find(
            (th) => th.owner === (room?.id ?? person?.id) && th.id === id,
          )?.id;
    return {
      ...chat,
      ...(room ? { room: room.id } : { member: person?.id }),
      thread,
    };
  }
  const owner = lastChatOwner(book) ?? messageIndex(book).keys().next().value;
  return owner && book.rooms.some((r) => r.id === owner)
    ? { ...chat, room: owner }
    : { ...chat, member: owner ?? leaderId };
}

// Draft content stays in this window and never goes to the task journal until submitted.
type Draft = {
  images?: import("../../lib/deliveryImages").DraftImage[];
  choice?: import("../../lib/chatModels").ModelChoice;
  native?: boolean;
  body: string;
  thread: string;
  scope: string;
  options: import("./model").Options;
};
const drafts = new Map<string, Map<string, Draft>>();
// Bound the in-memory PNG payload across conversations without evicting unsent drafts.
export function fitsImageBudget(
  owner: string,
  thread: string,
  images: NonNullable<Draft["images"]>,
) {
  let size = images.reduce((sum, image) => sum + image.png.length, 0);
  for (const [person, entries] of drafts)
    for (const draft of entries.values()) {
      if (person === owner && draft.thread === thread) continue;
      for (const image of draft.images ?? []) size += image.png.length;
    }
  return size <= 64 * 1024 * 1024;
}
export function recallDraft(owner: string, book: Book, threadId?: string) {
  const entries = drafts.get(owner);
  const draft =
    threadId === undefined
      ? Array.from(entries?.values() ?? []).at(-1)
      : entries?.get(threadId);
  if (!draft) return;
  if (
    draft.thread &&
    !book.threads.some((th) => th.id === draft.thread && th.owner === owner)
  )
    return;
  return draft;
}
export function keepDraft(
  owner: string,
  draft?: Draft,
  thread = draft?.thread,
) {
  if (thread === undefined) {
    drafts.delete(owner);
    return;
  }
  const entries = drafts.get(owner) ?? new Map<string, Draft>();
  entries.delete(thread);
  if (draft?.body || draft?.choice || draft?.images?.length)
    entries.set(thread, draft);
  if (entries.size) drafts.set(owner, entries);
  else drafts.delete(owner);
}
