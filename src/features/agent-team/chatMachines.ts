import type { MachineRef } from "@app/herdr";
import type { Profile, Room } from "./model";
import type { Text } from "./text";

type Member = Pick<Profile, "id" | "name"> & {
  machine?: Pick<MachineRef, "id" | "name">;
};
export type ChatLabel = { name: string; label: string; details: string };

export function chatIdentityFor(people: Member[], t: Text) {
  const members = new Map(people.map((p) => [p.id, p]));
  return (item: Member | Room): ChatLabel => {
    const ids = "ids" in item ? item.ids : [item.id];
    const hosts = new Set<string>();
    const details: string[] = [];
    let local = false;
    for (const id of ids) {
      const person = members.get(id);
      if (!person) continue;
      const machine = person.machine;
      const host = machine && (machine.name.trim() || machine.id);
      if (host) hosts.add(host);
      else local = true;
      details.push(person.name + " · " + (host || t("local")));
    }
    const label = hosts.size
      ? t(local ? "includesRemote" : "remote") + " · " + [...hosts].join(", ")
      : "";
    return {
      name: item.name,
      label,
      details: "ids" in item ? details.join("\n") : label,
    };
  };
}

export function matchesChat(identity: ChatLabel, text: string) {
  return (
    !text ||
    [identity.name, identity.label, identity.details].some((part) =>
      part.toLowerCase().includes(text),
    )
  );
}
