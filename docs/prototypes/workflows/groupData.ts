import { audience as recipients } from "../../../src/features/agent-team/rooms";
import { available, hosts, type Member, type Ticket } from "./agentData";
import { step, type Flow } from "./model";

export type ResultLink = {
  kind: "工单" | "工作流" | "任务";
  index: number;
  name: string;
};
export type Post = {
  author?: Member;
  text: string;
  at: string;
  link?: ResultLink;
  note?: string;
};
export type Room = {
  id: string;
  name: string;
  ids: string[];
  replyTo: string;
  posts: Post[];
  draft: string;
};
export function roster(room: Room, people: Member[]) {
  return room.ids.flatMap((id) => people.filter((m) => m.id === id));
}
export function now() {
  return new Date().toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
export function audience(text: string, people: Member[], replyTo = "mentions") {
  const chosen = recipients(
    text,
    { ids: people.map((p) => p.id), replyTo },
    people,
  );
  return {
    all: !!chosen?.length && chosen.length === people.length,
    targets: chosen ?? [],
    invalid: !chosen,
  };
}
export function replyMode(ids: string[], previous = "mentions") {
  return previous === "all" || ids.includes(previous) ? previous : "mentions";
}
const advice: Record<string, string> = {
  lead: "我会先确认当前负责人、依赖和交付标准，等结果齐全再推进。",
  triage: "建议补齐受影响的版本、复现条件和日志，登记前先查重。",
  fix: "我会先构造最小复现用例，再定位改动范围并补回归测试。",
  win: "我会核对 Windows 构建号、系统版本和复现日志，保留回归报告。",
  linux: "我会检查 Linux 的构建依赖、安装流程和产物版本。",
  review: "建议把改动范围、失败分支和回归结果放在同一版本下审查。",
};
export function exchange(
  text: string,
  people: Member[],
  tickets: Ticket[],
  options: { author?: Member; target?: Member; replyTo?: string } = {},
): Post[] {
  const at = now();
  const { author, target, replyTo } = options;
  const targets = (
    target ? [target] : audience(text, people, replyTo).targets
  ).filter((m) => m.id !== author?.id);
  const online = targets.filter(available);
  const offline = targets.filter((m) => !available(m)).map((m) => m.name);
  const note = [
    online.length > 1 ? online.length + " 位成员并行回复" : "",
    offline.length ? "未送达 · " + offline.join("、") + " 离线" : "",
    !targets.length ? "仅记录讨论，@成员可邀请回复" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const number = text.match(/#(\d+)/)?.[1];
  const ticket = tickets.find((t) => String(t.id) === number);

  return [
    { author, text, at, note },
    ...online.map((m) => ({
      author: m,
      at,
      text:
        (author ? "收到 " + author.name + " 的交接。" : "") +
        (ticket
          ? "#" + ticket.id + " · " + ticket.activity + "。" + ticket.next + " "
          : "") +
        (advice[m.id] ?? "我会结合职责处理这项请求。" + m.goal),
      note:
        m.host > 0 ? hosts[m.host].split(" · ")[1] + " · 已送达" : undefined,
    })),
  ];
}
export function summary(room: Room) {
  const relevant = room.posts.filter((p) => !p.link);
  const offset = relevant.map((p) => !p.author).lastIndexOf(true);
  return relevant
    .slice(Math.max(0, offset))
    .map((p) => (p.author?.name ?? "我") + " · " + p.text)
    .join("\n");
}
export function groupFlow(
  name: string,
  description: string,
  owner: Member,
): Flow {
  const nodes = [
    step("n1", "manual", "手动触发", "确认本次讨论的目标和版本"),
    {
      ...step("n2", "agent", owner.name + " · " + name, description),
      agent: owner.tool,
    },
    step("n3", "approval", "人工核对结果", "核对交付依据，确认是否通过"),
    step("n4", "output", "整理结论", "汇总结果与尚未解决的问题"),
  ];
  return {
    name,
    nodes,
    edges: nodes
      .slice(1)
      .map((node, i) => ({ from: nodes[i].id, to: node.id })),
  };
}
export function groupTicket(
  tickets: Ticket[],
  room: Room,
  title: string,
  description: string,
  owner: Member,
): Ticket {
  return {
    id: Math.max(0, ...tickets.map((t) => t.id)) + 1,
    title,
    platform: "待确认",
    lane: 0,
    sourceRoom: room.name,
    owner: owner.id,
    activity: "等待 " + owner.name + " 分诊",
    next: description,
    log: ["从「" + room.name + "」转入，负责人 · " + owner.name],
  };
}
