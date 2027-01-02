import { describe, it, expect } from "vitest";
import {
  checkOrigin,
  discussionLines,
  saveRequirement,
  sourceOf,
  eligibleMembers,
  summarize,
  type Requirement,
} from "../groupWork";
import {
  firstBook,
  emptyProfile,
  type Room,
  type Thread,
  type Book,
} from "../model";
import { roster } from "../rooms";
import { chatThreads } from "../messages";

const t = (key: string) => key;
function setup() {
  const book: Book = firstBook("lead");
  const room: Room = roster("Demo", ["coco", "reviewer"]);
  const project = { id: "demo", name: "Project", path: "/demo" };
  book.people[0].links = [
    { projectId: project.id, path: project.path, memory: "" },
  ];
  book.people.push(
    { ...emptyProfile("reviewer"), name: "Reviewer" },
    { ...emptyProfile("other"), links: book.people[0].links },
  );
  const thread: Thread = {
    id: "chat",
    title: "Test",
    projectId: project.id,
    owner: room.id,
    created: 1,
    messages: [
      { id: "q", body: "最终决定：用蓝色。", at: 1, deliveries: [] },
      {
        id: "a",
        body: "最终决定：用绿色。\n验收标准：切换主题后保持一致\n待确认：色号",
        at: 2,
        deliveries: [],
      },
      { id: "t", body: "private", terminalOnly: true, at: 3, deliveries: [] },
    ],
  };
  book.threads.push(thread);
  book.rooms.push(room);
  const source = sourceOf(room, thread);
  const note: Requirement = {
    ...summarize(thread, room, new Map(), t),
    id: "note",
    at: 4,
    source,
  };
  return { book, room, project, thread, source, note };
}

describe("group work", () => {
  it("limits a draft to decisions in the active topic, ignoring terminal events", () => {
    const { note, source } = setup();
    expect(source.messageId).toBe("a");
    expect(note.body).toContain("绿色");
    expect(note.body).not.toMatch(/蓝色|private/);
    expect(note.criteria).toBe("切换主题后保持一致");
    expect(note.pending).toContain("色号");
  });
  it("rejects duplicate and stale conversions without merging task history into chat", () => {
    const { book, note, source, thread } = setup();
    const saved = saveRequirement(book, note, t);
    expect(() => saveRequirement(saved, note, t)).toThrow("changed");
    thread.messages.push({
      id: "more",
      at: 6,
      body: "补充要求",
      deliveries: [],
    });
    expect(checkOrigin(book, source)).toBe(false);
    expect(
      saveRequirement(
        saved,
        { ...note, id: "next", source: sourceOf(book.rooms[0], thread) },
        t,
      ).requirements,
    ).toHaveLength(2);
    saved.runs.push({
      id: "r",
      title: "Run",
      projectId: "demo",
      at: 7,
      state: "sent",
      notes: [],
      thread: "exec",
      source,
    });
    saved.threads.push({ ...thread, id: "exec" });
    expect(chatThreads(saved)).toEqual([thread]);
  });
  it("allows only current group members bound to the current project path", () => {
    const { book, room, project } = setup();
    expect(eligibleMembers(book, room, project).map((p) => p.id)).toEqual([
      "coco",
    ]);
    expect(
      eligibleMembers(book, room, { ...project, path: "/changed" }),
    ).toEqual([]);
    expect(
      eligibleMembers(book, { ...room, ids: ["reviewer"] }, project),
    ).toEqual([]);
  });
});

it("tracks new public replies but excludes removed seats and other conversations", () => {
  const { thread, room } = setup();
  const last = thread.messages[1];
  last.seats = [room.seats.coco];
  last.deliveries.push({
    id: "visible",
    member: "coco",
    name: "Coco",
    state: "sent",
    path: "/demo",
    tool: "codex",
  });
  const answers = new Map<string, string>();
  const original = discussionLines(thread, room, answers);
  answers.set("other", "unrelated");
  expect(discussionLines(thread, room, answers)).toEqual(original);
  answers.set("visible", "New reply");
  expect(discussionLines(thread, room, answers)).not.toEqual(original);
  expect(
    discussionLines(thread, { ...room, seats: { coco: "new" } }, answers),
  ).toEqual(original);
});
