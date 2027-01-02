import { expect, it } from "vitest";
import { defaultOptions, firstBook, type Thread } from "../model";
import {
  fitsImageBudget,
  initialMessage,
  messageIndex,
  recallDraft,
  keepDraft,
} from "../messages";
import { forkDraft } from "../sessionTimeline";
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
  expect(
    initialMessage(
      book,
      new URLSearchParams({ room: room.id, thread: "chat" }),
    ),
  ).toMatchObject({ room: room.id, thread: "chat" });
  expect(
    initialMessage(
      book,
      new URLSearchParams({ room: room.id, thread: "task" }),
    ),
  ).toMatchObject({ room: room.id, thread: undefined });
  expect(
    initialMessage(book, new URLSearchParams({ member: "coco", thread: "" })),
  ).toMatchObject({ member: "coco", thread: "" });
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
  keepDraft("coco", {
    thread: "",
    body: "new draft",
    scope: "site",
    options: defaultOptions,
  });
  expect(recallDraft("coco", book, "one")?.body).toBe("unsent");
  expect(recallDraft("coco", book, "")?.body).toBe("new draft");
  keepDraft("coco", undefined, "");
  expect(recallDraft("coco", book, "one")?.body).toBe("unsent");
  book.threads = [];
  expect(recallDraft("coco", book)).toBeUndefined();
  keepDraft("coco");
});

it("keeps an image-only draft in its own window thread until it is cleared", () => {
  const book = firstBook("lead");
  const images = [{ id: "1", name: "image.png", png: "image" }];
  keepDraft("coco", {
    thread: "",
    body: "",
    scope: "site",
    images,
    options: defaultOptions,
  });
  expect(recallDraft("coco", book, "")?.images).toEqual(images);
  expect(recallDraft("peer", book)).toBeUndefined();
  keepDraft("coco", undefined, "");
  expect(recallDraft("coco", book)).toBeUndefined();
});

it("retains both sides of a turn when the question exceeds the draft budget", () => {
  const draft = forkDraft(
    "a".repeat(8000),
    "reply body" + "b".repeat(8000),
    (key) => key,
  );
  expect(draft).toContain("forkQuestion · aaa");
  expect(draft).toContain("forkAnswer · reply body");
  expect(draft.length).toBeLessThanOrEqual(7402);
});

it("bounds unsent images across chats without counting the edited draft twice", () => {
  const images = Array(17).fill({
    id: "img",
    name: "large.png",
    png: "A".repeat(2 * 1024 * 1024),
  });
  keepDraft("first", {
    thread: "",
    body: "",
    scope: "site",
    options: defaultOptions,
    images,
  });
  expect(fitsImageBudget("first", "", images)).toBe(true);
  expect(fitsImageBudget("other", "", images)).toBe(false);
  keepDraft("first");
});
