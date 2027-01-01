import { removalBlock, removeEntry } from "../removal";
import { describe, expect, it } from "vitest";
import {
  compilePrompt,
  defaultOptions,
  emptyProfile,
  firstBook,
  previousTarget,
  validBinding,
  type Thread,
} from "../model";
import { audience, memberHistory, roster } from "../rooms";

const people = ["Coco", "Coco QA", "审核", "Outside"].map((name, i) => ({
  ...emptyProfile(String(i)),
  name,
}));
const room = roster("QA", ["0", "1", "2"]);
describe("agent teams and chat membership", () => {
  it("creates only the coordinator and the automation team, with no group or job", () => {
    const book = firstBook("lead");
    expect(book.people).toEqual([
      { ...emptyProfile("coco"), name: "Coco", role: "lead", team: true },
    ]);
    expect(book.team).toBe("AutoTeam");
    expect([book.rooms, book.threads, book.runs]).toEqual([[], [], []]);
  });
  it("picks only chat members, regardless of automation membership", () => {
    expect(audience("note", room, people)).toEqual([]);
    expect(audience("note", { ...room, replyTo: "2" }, people)).toEqual([
      people[2],
    ]);
    expect(
      audience(
        "@Coco QA，@审核请复核 @审核",
        { ...room, replyTo: "all" },
        people,
      ),
    ).toEqual(people.slice(1, 3));
    expect(audience("＠COCO请处理", room, people)).toEqual([people[0]]);
    for (const body of ["@everyone", "@all 看下", "@所有人，早"])
      expect(audience(body, room, people)).toEqual(people.slice(0, 3));
  });
  it("cannot wake a room by typo, pasting code, links or email", () => {
    for (const body of [
      "@Outside hi",
      "@CocoNot",
      "@Coco @bad",
      "@everyoneElse",
    ])
      expect(audience(body, { ...room, replyTo: "all" }, people)).toBeNull();
    expect(
      audience(
        "x@Coco.com https://test/@all \n> @everyone\n`@审核`\n```\n@everyone\n```",
        room,
        people,
      ),
    ).toEqual([]);
  });
  it("preserves a renamed seat and isolates someone who left and rejoined", () => {
    const next = roster("new", ["1", "2"], { ...room, replyTo: "0" });
    const rejoined = roster("new", room.ids, next);
    expect(next.replyTo).toBe("mentions");
    const thread: Thread = {
      id: "id",
      owner: room.id,
      title: "one",
      projectId: "a",
      created: 1,
      messages: [
        {
          id: "m",
          body: "old",
          at: 2,
          deliveries: [],
          seats: Object.values(room.seats),
        },
      ],
    };
    expect(memberHistory(thread, rejoined, "0")?.messages).toEqual([]);
    expect(memberHistory(thread, rejoined, "1")?.messages).toEqual(
      thread.messages,
    );
  });
  it("selects the exact project binding and includes only requested context", () => {
    const project = { id: "a", path: "/a", name: "site" };
    const p = {
      ...people[0],
      memory: "stable",
      skills: ["test"],
      links: ["a", "b"].map((id) => ({
        projectId: id,
        path: "/" + id,
        memory: "memo-" + id,
      })),
    };
    const prompt = compilePrompt(p, project, "go", defaultOptions);
    expect(prompt).toContain("memo-a");
    expect(prompt).not.toContain("memo-b");
    expect(
      compilePrompt(p, project, "go", { ...defaultOptions, memory: false }),
    ).not.toContain("stable");
    expect(validBinding(p, { ...project, path: "/new" })).toBeUndefined();
    expect(() =>
      compilePrompt(p, { ...project, id: "b" }, "go", defaultOptions),
    ).toThrow();
    expect(previousTarget(undefined, p, "/a")).toBeUndefined();
  });
});

it("protects the lead, group members and outstanding work while retaining archived receipts", () => {
  const book = { ...firstBook("lead"), rooms: [room] };
  expect(() => removeEntry(book, "coco")).toThrow();
  expect(removalBlock(book, "0")).toBe("inRoom");
  const noRoom = removeEntry(book, room.id);
  noRoom.people.push(people[0]);
  noRoom.threads.push({
    id: "t",
    owner: "0",
    projectId: "a",
    title: "work",
    created: 1,
    messages: [],
  });
  noRoom.runs.push({
    id: "run",
    thread: "t",
    projectId: "a",
    title: "work",
    at: 1,
    state: "sent",
    notes: [],
  });
  expect(removalBlock(noRoom, "0")).toBe("inTask");
  noRoom.runs[0].state = "archived";
  const result = removeEntry(noRoom, "0");
  expect(result.threads).toEqual(noRoom.threads);
  expect(result.people.map((p) => p.id)).toEqual(["coco"]);
});
