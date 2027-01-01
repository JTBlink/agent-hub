import { provider } from "./providers";
import { probeProvider, startNative } from "./nativeChat";
import { audience, memberHistory } from "./rooms";
import type { Text } from "./text";
import { workspace } from "./store";
import { deliver } from "./runtime";
import {
  compilePrompt,
  deliveryState,
  previousTarget,
  validBinding,
  matchesMachine,
  type Book,
  type Room,
  type Delivery,
  type Options,
  type Profile,
  type ProjectRef,
  type Thread,
  type Run,
} from "./model";

export interface Request {
  choice?: Delivery["choice"];
  native?: boolean;
  people: Profile[];
  project: ProjectRef;
  body: string;
  options: Options;
  thread?: Thread;
  owner: string;
  room?: Room;
  task?: boolean;
  from?: string;
  revisionOf?: Run;
  workflowRequest?: string;
  terminalOnly?: boolean;
  turn?: string;
}
export function plan(input: Request, t: Text) {
  const { people, project, body, options, thread, owner } = input;
  if (
    (input.choice &&
      (!input.native ||
        input.room ||
        input.task ||
        people[0]?.machine ||
        input.choice.tool !== people[0]?.tool)) ||
    (!!thread && !!thread.native !== !!input.native) ||
    (input.native &&
      (input.terminalOnly ||
        (!input.task && !input.room && people.length !== 1) ||
        people.some((p) => !provider(p.tool, !!p.machine).native))) ||
    (input.terminalOnly && (people.length !== 1 || input.task || input.from)) ||
    (!input.room && !people.length) ||
    !body.trim() ||
    (thread && (thread.owner !== owner || thread.projectId !== project.id))
  )
    throw new Error(t("changed"));
  if (new Set(people.map((p) => p.id)).size !== people.length)
    throw new Error(t("changed"));
  return people.map((p, i) => {
    if (p.tool === "custom_acp" && !input.native)
      throw new Error(t("customAcp"));
    const link = validBinding(p, project);
    if (!link) throw new Error(p.name + " · " + t("notLinked"));
    const history = memberHistory(thread, input.room, p.id);
    const last = history?.messages
      .flatMap((m) => m.deliveries)
      .reverse()
      .find((d) => d.member === p.id);
    if (last?.state === "unknown" || last?.state === "sending")
      throw new Error(t("previousContext"));
    if (
      last &&
      (last.tool !== p.tool || !matchesMachine(last.machine, p.machine))
    )
      throw new Error(t("changed"));
    if (input.terminalOnly && last?.target) throw new Error(t("changed"));
    const content = input.terminalOnly
      ? ""
      : compilePrompt(
          p,
          project,
          body,
          options,
          history,
          !!input.task && i > 0,
          input.room,
        );
    const prompt =
      input.turn &&
      !input.native &&
      provider(p.tool).history &&
      !input.terminalOnly
        ? "[AgentHub:" + input.turn + "]\n" + content
        : content;
    if (new TextEncoder().encode(prompt).length > 32768)
      throw new Error(t("tooLong"));
    return { p, link, prompt, previous: previousTarget(history, p, link.path) };
  });
}
export async function dispatch(
  input: Request,
  t: Text,
  onRecorded?: (id: string) => void,
) {
  const targets = plan(input, t);
  if (input.native)
    for (const { p } of targets) {
      if (
        input.thread?.messages.some((m) =>
          m.deliveries.some((d) => d.member === p.id),
        )
      )
        continue;
      const check = await probeProvider(p.tool, p.machine);
      if (check.status !== "ready")
        throw new Error(t("probe_" + check.status) + " " + t("notSubmitted"));
    }
  const at = Date.now(),
    messageId = crypto.randomUUID();
  const thread = input.thread ?? {
    id: crypto.randomUUID(),
    native: input.native,
    projectId: input.project.id,
    created: at,
    owner: input.owner,
    title: input.body.slice(0, 60),
    messages: [],
  };
  const deliveries: Delivery[] = targets.map(({ p, link }) => ({
    id: crypto.randomUUID(),
    name: p.name,
    member: p.id,
    choice: input.choice,
    native: input.native,
    turn:
      provider(p.tool).history && !input.terminalOnly ? input.turn : undefined,
    path: link.path,
    tool: p.tool,
    machine: p.machine,
    state: "sending",
  }));
  const message = {
    id: messageId,
    body: input.body,
    at,
    deliveries,
    from: input.from,
    terminalOnly: input.terminalOnly,
    seats: input.room && Object.values(input.room.seats),
  };
  const next = { ...thread, messages: [...thread.messages, message] };
  const task: Run | undefined = input.revisionOf
    ? { ...input.revisionOf, message: messageId, state: "pending" }
    : input.task
      ? {
          id: input.workflowRequest ?? crypto.randomUUID(),
          thread: thread.id,
          message: messageId,
          title: thread.title,
          projectId: thread.projectId,
          at,
          state: "pending",
          notes: [],
        }
      : undefined;
  await workspace.change((b) => {
    if (
      input.thread &&
      b.threads.find((r) => r.id === thread.id) !== input.thread
    )
      throw new Error(t("changed"));
    if (
      input.revisionOf &&
      (!b.runs.includes(input.revisionOf) ||
        input.revisionOf.thread !== thread.id ||
        input.revisionOf.state !== "returned")
    )
      throw new Error(t("changed"));
    if (
      input.workflowRequest &&
      b.runs.some((row) => row.id === input.workflowRequest)
    )
      throw new Error(t("changed"));
    const { room, people, from, owner } = input;
    if (room) {
      if (owner !== room.id || !b.rooms.includes(room))
        throw new Error(t("changed"));
      if (input.terminalOnly) {
        if (!room.ids.includes(people[0].id)) throw new Error(t("changed"));
      } else if (from) {
        if (
          !room.ids.includes(from) ||
          people.length !== 1 ||
          !room.ids.includes(people[0].id) ||
          people[0].id === from
        )
          throw new Error(t("changed"));
      } else {
        const expected = audience(input.body, room, b.people);
        if (
          !expected ||
          expected.length !== people.length ||
          expected.some((p, i) => p !== people[i])
        )
          throw new Error(t("badMention"));
      }
    } else if (!input.task && (people.length !== 1 || owner !== people[0].id))
      throw new Error(t("changed"));
    if (targets.some(({ p }) => !b.people.includes(p)))
      throw new Error(t("changed"));
    return {
      ...b,
      threads: [next, ...b.threads.filter((r) => r.id !== thread.id)],
      runs: task ? [task, ...b.runs.filter((r) => r.id !== task.id)] : b.runs,
    };
  });
  onRecorded?.(thread.id);
  // Persist the intent before any HC request. A lost acknowledgement is never retried automatically.
  if (deliveries.length) {
    const rows = await workspace.perform(() =>
      Promise.all(
        targets.map(({ link, prompt, previous }, i) =>
          input.native
            ? startNative(deliveries[i], prompt, t)
            : deliver(
                deliveries[i],
                input.project,
                link.space,
                prompt,
                previous,
                t,
                !input.room && !input.task,
              ),
        ),
      ),
    );
    await workspace.change((b) => ({
      ...b,
      threads: b.threads.map((r) =>
        r.id !== thread.id
          ? r
          : {
              ...r,
              messages: r.messages.map((m) =>
                m.id === messageId ? { ...m, deliveries: rows } : m,
              ),
            },
      ),
      runs: b.runs.map((r) =>
        r.id === task?.id ? { ...r, state: deliveryState(rows) } : r,
      ),
    }));
  }
  return { thread: thread.id, task: task?.id };
}

export function updateRun(b: Book, id: string, patch: Partial<Run>): Book {
  return {
    ...b,
    runs: b.runs.map((r) => (r.id === id ? { ...r, ...patch } : r)),
  };
}
