import { useState, useLayoutEffect } from "react";
import type { DraftImage } from "../../lib/deliveryImages";
import { provider } from "./providers";
import { rememberedThread } from "./chatWorkspace";
import { keepDraft, recallDraft } from "./messages";
import {
  defaultOptions,
  generalChat,
  type ProjectRef,
  type Run,
  type Book,
  type Thread,
  type Profile,
  type Room,
} from "./model";
import type { ModelChoice } from "../../lib/chatModels";

export function useChatDraft({
  book,
  owner,
  person,
  threadId,
  revisionOf,
  selection: selectionRef,
  team,
  primary,
  task,
  room,
  initial,
  availableProjects,
}: {
  book: Book;
  owner: string;
  person: Profile;
  threadId?: string;
  revisionOf?: Run;
  selection: React.RefObject<string | undefined>;
  team: Profile[];
  primary: Profile;
  task: boolean;
  room?: Room;
  initial?: string;
  availableProjects: ProjectRef[];
}) {
  const defaultProject =
    availableProjects[0]?.id === generalChat
      ? generalChat
      : availableProjects.length === 1
        ? availableProjects[0].id
        : "";
  const activeThread = threadId ?? rememberedThread(book, owner);
  const draft = task ? undefined : recallDraft(owner, book, activeThread);
  const threads = book.threads.filter(
    (r) => r.owner === owner && !book.runs.some((j) => j.thread === r.id),
  );
  const latest = threads.find(
    (r) => activeThread === undefined || r.id === activeThread,
  );
  const [id, select] = useState(
    revisionOf
      ? (revisionOf.thread ?? "")
      : task
        ? ""
        : (draft?.thread ?? latest?.id ?? ""),
  );
  useLayoutEffect(() => {
    if (!task) selectionRef.current = id;
  }, [task, id, selectionRef]);
  const thread = book.threads.find((r) => r.owner === owner && r.id === id);
  const canChoose =
    (room
      ? team.some((m) => provider(m.tool).native)
      : provider(primary.tool).native) &&
    !thread &&
    !/^Win/.test(navigator.platform);

  const group = !!room;
  const preferNative =
    !task && (!room || team.every((p) => provider(p.tool).native));
  const [requestedNative, mode] = useState(draft?.native ?? preferNative);
  const native = thread
    ? !!thread.native
    : canChoose &&
      (requestedNative || (!group && person.tool === "custom_acp"));
  const [scope, choose] = useState(
    thread?.projectId ?? draft?.scope ?? defaultProject,
  );
  const [body, setBody] = useState(initial ?? draft?.body ?? "");
  const [images, setImages] = useState<DraftImage[]>(draft?.images ?? []);
  const [options, toggle] = useState(draft?.options ?? defaultOptions);
  const [picked, pick] = useState(draft?.choice);
  const last = thread?.messages.at(-1)?.deliveries[0]?.choice;
  const current = picked ?? last;
  const choice =
    current?.tool === person.tool && !person.machine && !group && !task
      ? current
      : undefined;
  const [handoff, transfer] = useState<{ from: string; to: string }>();

  function edit(
    value: string,
    selectedMode = native,
    model = choice,
    attachments = images,
  ) {
    setBody(value);
    if (!task && !handoff)
      keepDraft(owner, {
        native: selectedMode,
        body: value,
        images: attachments,
        scope,
        thread: id,
        options,
        choice: model,
      });
  }
  function editImages(next: DraftImage[]) {
    setImages(next);
    edit(body, native, choice, next);
  }
  function changeModel(model: ModelChoice) {
    pick(model);
    edit(body, native, model);
  }
  function changeMode(value: boolean) {
    mode(value);
    edit(body, value);
  }
  function restore(next?: Thread) {
    select(next?.id ?? "");
    const saved = recallDraft(owner, book, next?.id ?? "");
    mode(saved?.native ?? preferNative);
    choose(next?.projectId ?? saved?.scope ?? defaultProject);
    transfer(undefined);
    setBody(saved?.body ?? "");
    setImages(saved?.images ?? []);
    toggle(saved?.options ?? defaultOptions);
    pick(saved?.choice);
  }
  function resetProject(v: string) {
    select("");
    transfer(undefined);
    const reset = handoff || (!task && scope && id);
    const text = reset ? "" : body;
    const attachments = reset ? [] : images;
    setImages(attachments);
    const model = thread ? undefined : choice;
    if (!task && !handoff)
      keepDraft(owner, {
        native,
        body: text,
        images: attachments,
        scope: v,
        thread: "",
        options: defaultOptions,
        choice: model,
      });
    setBody(text);
    toggle(defaultOptions);
    choose(v);
    pick(model);
    if (thread) mode(!!thread.native);
  }
  return {
    id,
    select,
    thread,
    threads,
    canChoose,
    native,
    scope,
    choose,
    body,
    setBody,
    images,
    setImages,
    editImages,
    edit,
    options,
    toggle,
    choice,
    changeModel,
    changeMode,
    restore,
    resetProject,
    handoff,
    transfer,
  };
}
