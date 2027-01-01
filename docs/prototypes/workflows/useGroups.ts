import { useState } from "react";
import { assign, type Assignment, type Member } from "./agentData";
import {
  groupFlow,
  groupTicket,
  type Room,
  type ResultLink,
} from "./groupData";
import type { Props, Mode } from "./AgentWorkspace";

export function useGroups(
  props: Props,
  jobs: Assignment[],
  record: (j: Assignment[]) => void,
  show: (m: Mode) => void,
) {
  const [list, set] = useState<Room[]>([]);
  const [id, choose] = useState<string>();

  const current = list.find((r) => r.id === id);
  function enter(room?: Room) {
    if (!room) {
      show("group-new");
      return;
    }
    show(null);
    choose(room.id);
    props.groupPage(true);
    if (window.innerWidth < 880) props.showAgents(false);
    if (window.innerWidth < 1120) props.showChat(false);
  }
  function change(room: Room) {
    set((list) => list.map((r) => (r.id === room.id ? room : r)));
  }
  function save(room: Room) {
    if (!list.some((r) => r.id === room.id)) set((list) => [room, ...list]);
    else change(room);
    enter(room);
  }
  function create(
    room: Room,
    kind: ResultLink["kind"],
    owner: Member,
    title: string,
    body: string,
  ): ResultLink {
    if (kind === "工单") {
      const ticket = groupTicket(props.tickets, room, title, body, owner);
      props.updateTickets([ticket, ...props.tickets]);
      props.board(0);
      return {
        kind,
        index: ticket.id,
        name: "#" + ticket.id + " " + ticket.title,
      };
    }
    if (kind === "工作流") {
      const index = props.createFlow(groupFlow(title, body, owner));
      return { kind, index, name: title };
    }
    const assignment = assign(title, [owner])!;
    record([{ ...assignment, description: body }, ...jobs]);
    show(-1);
    return { kind, index: jobs.length, name: title };
  }
  function open(link: ResultLink) {
    if (link.kind === "工作流") props.openFlow(link.index);
    else if (link.kind === "工单") show(link.index);
    else show(link.index - jobs.length);
  }
  return { list, current, enter, change, save, create, open };
}
