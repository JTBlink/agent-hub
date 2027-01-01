import { it, expect } from "vitest";
import { members, sampleTickets, handler } from "../agentData";
import {
  type Room,
  replyMode,
  roster,
  exchange,
  audience,
  summary,
  groupFlow,
  groupTicket,
} from "../groupData";
import { validate } from "../model";

const development: Room = {
  id: "demo",
  name: "研发",
  ids: ["lead", "fix", "win", "review"],
  draft: "",
  replyTo: "mentions",
  posts: [{ text: "送测", at: "09:00" }],
};
const release: Room = {
  ...development,
  ids: ["lead", "win", "review", "linux", "notes"],
};
it("defaults to the first picked member, honours explicit mentions over a group setting and resets removed responders", () => {
  const group = roster(development, members);
  expect(replyMode(development.ids)).toBe("lead");
  expect(audience("讨论", group).targets).toHaveLength(0);
  expect(audience("讨论", group, "fix").targets.map((m) => m.id)).toEqual([
    "fix",
  ]);
  expect(
    audience("@审查员 讨论", group, "all").targets.map((m) => m.id),
  ).toEqual(["review"]);
  expect(audience("@未知", group, "all").targets).toHaveLength(0);
  expect(audience("@所有人 请检查", group, "fix").all).toBe(true);
  expect(audience("讨论", group, "all").all).toBe(true);
  expect(audience("@everyone", group).all).toBe(true);
  expect(audience("@审查员 @未知", group, "all").invalid).toBe(true);
  expect(replyMode(["lead", "fix"], "win")).toBe("mentions");
});
it("only addresses group members and deduplicates mentions across machines", () => {
  const group = roster(development, members);
  const { targets } = audience(
    "@Windows 验证员 ＠审查员 @审查员 讨论 @文档助手",
    group,
  );
  expect(targets.map((m) => m.id)).toEqual(["win", "review"]);
  expect(exchange("记录讨论", group, [])).toHaveLength(1);
  expect(
    exchange("@审查员 核对 #1416", group, sampleTickets)[1].text,
  ).toContain("远端回执缺失");
});
it("shows undelivered offline mentions, excluding them from replies", () => {
  const group = roster(release, members);
  const [post, ...responses] = exchange("@所有人 今天有哪些风险？", group, []);
  expect(post.note).toContain("文档助手 离线");
  expect(responses.map((p) => p.author?.id)).toEqual([
    "lead",
    "win",
    "review",
    "linux",
  ]);
});
it("confines a handoff to the selected recipient even when the quote mentions the whole group", () => {
  const group = roster(development, members);
  const rows = exchange("@所有人 复核", group, [], {
    author: group[1],
    target: group[2],
  });
  expect(rows.map((p) => p.author?.id)).toEqual(["fix", "win"]);
});
it("creates independent board items and editable manual flows from the latest exchange", () => {
  const room = development;
  const group = roster(room, members);
  const text = summary({
    ...room,
    posts: [...room.posts, ...exchange("@审查员 请确认变更", group, [])],
  });
  expect(text).toContain("请确认变更");
  expect(text).not.toContain("送测");
  const owner = group[3];
  const ticket = groupTicket(sampleTickets, room, "新工单", text, owner);
  expect(handler(ticket)).toEqual(owner.id);
  expect(ticket.step).toBeUndefined();
  expect(sampleTickets.some((t) => t.id === ticket.id)).toBe(false);
  const flow = groupFlow("审查", text, owner);
  expect(validate(flow)).toBeFalsy();
  expect(flow.nodes[0].kind).toBe("manual");
  expect(flow.nodes[1].agent).toBe(owner.tool);
});
