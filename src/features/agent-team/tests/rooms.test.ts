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
import { quotedDraft } from "../sessionTimeline";
import { audience, memberHistory, roster, initialResponder } from "../rooms";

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
    expect(audience("note", room, people)).toEqual([people[0]]);
    expect(audience("note", { ...room, replyTo: "mentions" }, people)).toEqual(
      [],
    );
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
        { ...room, replyTo: "mentions" },
        people,
      ),
    ).toEqual([]);
  });
  it("uses pick order for ordinary posts and keeps an explicit quiet mode on edits", () => {
    const group = roster("Demo", ["2", "0"]);
    expect(audience("都能发言吗", group, people)).toEqual([people[2]]);
    expect(audience("@Coco hi", group, people)).toEqual([people[0]]);
    expect(audience("@everyone", group, people)).toEqual([
      people[2],
      people[0],
    ]);
    expect(roster("Edit", ["0", "2"], group).replyTo).toBe("2");
    expect(
      roster("Edit", ["0", "2"], { ...group, replyTo: "mentions" }).replyTo,
    ).toBe("mentions");
  });
  it("addresses quoted replies without replacing explicit or invalid mentions", () => {
    const targets = (body: string) =>
      audience(quotedDraft(body, "@everyone", "审核", people), room, people);
    expect(targets("继续")).toEqual([people[2]]);
    expect(targets("@Coco QA 继续")).toEqual([people[1]]);
    expect(targets("@Unknown 继续")).toBeNull();
  });
  it("prefers a local default in mixed rooms and keeps remote-only rooms usable", () => {
    const remote = {
      ...people[0],
      machine: { id: "example", name: "remote", session: "test" },
    };
    expect(initialResponder([remote, people[2], people[1]])?.id).toBe("2");
    expect(initialResponder([remote])?.id).toBe("0");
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
