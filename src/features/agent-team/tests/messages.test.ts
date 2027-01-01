import { expect, it } from "vitest";
import { defaultOptions, firstBook, type Thread } from "../model";
import {
  initialMessage,
  messageIndex,
  recallDraft,
  keepDraft,
} from "../messages";
import { roster } from "../rooms";

it("keeps task runs out of chat navigation and restores the latest conversation", () => {
  const book = firstBook("lead");
  const room = roster("review", ["coco", "two"]);
  book.rooms = [room];
  const thread: Thread = {
    id: "task",
    owner: "coco",
    projectId: "site",
    created: 1,
    title: "work",
    messages: [],
  };
  book.threads = [thread, { ...thread, id: "chat", owner: room.id }];
  book.runs = [
    {
      id: "r",
      thread: thread.id,
      state: "sent",
      projectId: "site",
      title: "work",
      at: 1,
      notes: [],
    },
  ];
  expect([...messageIndex(book).keys()]).toEqual([room.id]);
  expect(initialMessage(book, new URLSearchParams())).toEqual({
    screen: "chat",
    room: room.id,
  });
  expect(
    initialMessage(book, new URLSearchParams("member=coco&thread=task")),
  ).toMatchObject({ member: "coco", thread: undefined });
});
it("does not reuse drafts across people or deleted threads", () => {
  const book = firstBook("lead");
  book.threads = [
    {
      id: "one",
      owner: "coco",
      projectId: "site",
      created: 1,
      title: "hi",
      messages: [],
    },
  ];
  keepDraft("coco", {
    body: "unsent",
    thread: "one",
    scope: "site",
    options: defaultOptions,
  });
  expect(recallDraft("coco", book)?.body).toBe("unsent");
  expect(recallDraft("peer", book)).toBeUndefined();
  expect(recallDraft("coco", book, "different")).toBeUndefined();
  book.threads = [];
  expect(recallDraft("coco", book)).toBeUndefined();
  keepDraft("coco");
});
