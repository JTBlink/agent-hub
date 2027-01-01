import type { Profile, Room, Thread } from "./model";

export function replyMode(ids: string[], previous?: string) {
  if (previous === undefined) return ids[0] ?? "mentions";
  return previous === "all" || ids.includes(previous) ? previous : "mentions";
}

export function roomMembers<T extends { id: string }>(
  ids: string[],
  people: T[],
) {
  const members = new Map(people.map((p) => [p.id, p]));
  return ids.flatMap((id) => members.get(id) ?? []);
}

// A mixed room starts in general chat, which only local members can receive.
export function initialResponder<T extends Pick<Profile, "id" | "machine">>(
  members: T[],
) {
  return members.find((p) => !p.machine) ?? members[0];
}

/** A seat survives a rename. Leaving and rejoining creates a fresh session boundary. */
export function roster(name: string, ids: string[], room?: Room): Room {
  return {
    name,
    ids,
    id: room?.id ?? crypto.randomUUID(),
    replyTo: replyMode(ids, room?.replyTo),
    seats: Object.fromEntries(
      ids.map((id) => [id, room?.seats[id] ?? crypto.randomUUID()]),
    ),
  };
}

export function memberHistory(
  thread: Thread | undefined,
  room: Room | undefined,
  id: string,
) {
  if (!thread || !room) return thread;
  const seat = room.seats[id];
  return {
    ...thread,
    messages: thread.messages.filter((m) => seat && m.seats?.includes(seat)),
  };
}

// Parse the same visible addresses for the live audience, preview and final delivery.
// An invalid leading address must never fall through to an all-members default.
export function audience<T extends Pick<Profile, "id" | "name">>(
  body: string,
  room: Pick<Room, "ids" | "replyTo">,
  people: T[],
): T[] | null {
  const members = roomMembers(room.ids, people);
  const longest = [...members].sort((a, b) => b.name.length - a.name.length);
  const prose = body
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`/gu, " ")
    .replace(/^(?:[ \t]*>| {4}|\t).*$/gmu, " ")
    .replace(/(?:https?:\/\/|www\.)\S+/giu, " ");
  const chosen = new Set<string>();
  let end = 0;
  for (const hit of prose.matchAll(/(?<![\w./+\-@＠])[@＠]/gu)) {
    const tail = prose.slice(hit.index + 1).toLowerCase();
    const leading =
      end >= 0 && /^[\s,:;，、：；]*$/u.test(prose.slice(end, hit.index));
    const member = longest.find(
      (m) =>
        tail.startsWith(m.name.toLowerCase()) &&
        /^(?:$|[\s,.:;!?，。：、；！？）)@＠]|\p{Script=Han})/u.test(
          tail.slice(m.name.length),
        ),
    );
    const everyone =
      /^(?:everyone|all|所有人)(?=$|[\s,.:;!?，。：、；！？）)]|\p{Script=Han})/u.exec(
        tail,
      );
    if (member) chosen.add(member.id);
    else if (everyone) members.forEach((p) => chosen.add(p.id));
    else if (leading) return null;
    end = leading
      ? hit.index + 1 + (member?.name.length ?? everyone?.[0].length ?? 0)
      : -1;
  }
  if (chosen.size) return members.filter((m) => chosen.has(m.id));
  if (room.replyTo === "all") return members;
  if (room.replyTo === "mentions") return [];
  const single = members.find((m) => m.id === room.replyTo);
  return single ? [single] : null;
}
