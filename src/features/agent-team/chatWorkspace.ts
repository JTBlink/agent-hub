import type { Book, Thread } from "./model";

type Workspace = { active: string; order: string[] };

// Window-local navigation only. Chat data stays in the Agent journal, never the terminal layout.
const workspaces = new Map<string, Workspace>();
let lastOwner: string | undefined;

export function rememberChat(owner: string, active: string, order: string[]) {
  workspaces.set(owner, { active, order });
  lastOwner = owner;
}

export function lastChatOwner(book: Book) {
  return book.people.some((p) => p.id === lastOwner) ||
    book.rooms.some((r) => r.id === lastOwner)
    ? lastOwner
    : undefined;
}

export function rememberedThread(book: Book, owner: string) {
  const id = workspaces.get(owner)?.active;
  if (
    id === "" ||
    (id &&
      book.threads.some((t) => t.id === id && t.owner === owner) &&
      !book.runs.some((r) => r.thread === id))
  )
    return id;
}

export function chatOrder(
  owner: string,
  threads: Thread[],
  current: string,
  previous = workspaces.get(owner)?.order ?? [],
) {
  // Old journals have no Home field. The earliest surviving conversation stays first
  // even when another thread is updated and moves to the front of the journal.
  const home =
    threads.reduce<Thread | undefined>(
      (first, th) => (!first || th.created < first.created ? th : first),
      undefined,
    )?.id ?? "";
  const available = new Set(threads.map((t) => t.id));
  const open = previous.filter(
    (id) => available.has(id) || (id === "" && current === ""),
  );
  return [...new Set([home, ...open, current])];
}
