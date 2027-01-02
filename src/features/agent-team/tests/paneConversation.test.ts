import { expect, it } from "vitest";
import { firstBook, type Delivery } from "../model";
import { paneConversation, type WorkspacePane } from "../paneConversation";
import { timeline } from "../sessionTimeline";

function setup() {
  const book = firstBook("lead");
  const project = { id: "demo", name: "demo", path: "/demo" };
  const target = {
    session: "default",
    workspace_id: "hc:space/1",
    pane_id: "hc:t7",
    terminal_id: "hc:identity",
    revision: 1,
    agent_session: null,
  };
  const pane: WorkspacePane = {
    project,
    tool: "codex",
    target,
    client: "viewer",
    draft: { current: undefined },
    back: () => {},
  };
  const row: Delivery = {
    id: "delivery",
    member: "coco",
    tool: "codex",
    state: "sent",
    name: "Coco",
    path: project.path,
    target: {
      local: {
        project_id: project.id,
        path: project.path,
        target: { ...target },
      },
    },
  };
  book.threads.push({
    id: "saved",
    owner: "coco",
    projectId: project.id,
    title: "demo",
    created: 1,
    messages: [{ id: "message", at: 1, body: "hi", deliveries: [row] }],
  });
  return { book, pane, row };
}

it("matches the exact Bot pane after title or revision changes, never by directory alone", () => {
  const { book, pane } = setup();
  pane.target.revision++;
  expect(paneConversation(book, pane)).toMatchObject({
    thread: { id: "saved" },
  });
  for (const key of ["session", "pane_id", "terminal_id"] as const) {
    expect(
      paneConversation(book, {
        ...pane,
        target: { ...pane.target, [key]: "other" },
      }),
    ).toBeUndefined();
  }
  expect(paneConversation(book, { ...pane, tool: "claude" })).toBe(
    "unavailable",
  );
  expect(
    paneConversation(book, {
      ...pane,
      project: { ...pane.project, path: "/other" },
    }),
  ).toBe("unavailable");
});

it("keeps the bound thread during submission and rejects a replaced target or a group", () => {
  const { book, pane, row } = setup();
  const thread = book.threads[0];
  thread.messages.push({
    id: "next",
    at: 2,
    body: "second",
    deliveries: [{ ...row, id: "d2", state: "sending", target: undefined }],
  });
  expect(paneConversation(book, pane)).toMatchObject({ thread });
  thread.messages[1].deliveries[0].state = "unknown";
  expect(paneConversation(book, pane)).toBe("unavailable");
  thread.messages.pop();
  thread.owner = "group";
  expect(paneConversation(book, pane)).toBe("unavailable");
});

it("only displays public terminal turns when no Bot owns the pane", () => {
  const turn = {
    id: "one",
    at: 1,
    body: "visible",
    tag: null,
    answer: "reply",
    status: "done" as const,
    progress: "",
    finishedAt: 2,
  };
  const rows = timeline(undefined, {
    sessionId: "cli",
    live: true,
    cursor: "cursor",
    turns: [
      turn,
      { ...turn, id: "two", tag: "hidden", body: "private context" },
    ],
  });
  expect(rows.map((r) => r.message.body)).toEqual(["visible"]);
  expect(rows[0].turn?.answer).toBe("reply");
});
