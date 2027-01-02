import { leaderId, type Book } from "./model";

// Keep historical task receipts intact. Personal conversations and group transcripts
// can be removed independently and never terminate running programs.
export function removalBlock(book: Book, id: string) {
  if (id === leaderId) return "leader";
  if (book.rooms.some((room) => room.ids.includes(id))) return "inRoom";
  if (
    book.runs.some(
      (run) =>
        run.state !== "archived" &&
        book.threads.some(
          (thread) =>
            thread.id === run.thread &&
            (thread.owner === id ||
              thread.messages.some((m) =>
                m.deliveries.some((d) => d.member === id),
              )),
        ),
    )
  )
    return "inTask";
}

export function removeEntry(book: Book, id: string): Book {
  const block = removalBlock(book, id);
  if (block) throw new Error(block);
  const tasks = new Set(book.runs.map((run) => run.thread));
  return {
    ...book,
    pinnedChats: book.pinnedChats?.filter((key) => key !== id),
    openedBots: book.openedBots?.filter((key) => key !== id),
    people: book.people.filter((p) => p.id !== id),
    rooms: book.rooms.filter((room) => room.id !== id),
    threads: book.threads.filter(
      (thread) => thread.owner !== id || tasks.has(thread.id),
    ),
  };
}
