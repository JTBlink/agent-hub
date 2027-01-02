// Keep all knowledge of the team journal and chat protocols behind this port.
import { getProjects } from "../../lib/tauri";
import i18n from "i18next";
import { workspace } from "./store";
import {
  defaultOptions,
  previousTarget,
  validBinding,
  type Book,
  type ProjectRef,
} from "./model";
import { provider } from "./providers";
import { dispatch, plan, type Request } from "./dispatch";
import { bindingKey, type MemberTarget } from "../workflows/engine";

const t = (key: string) => i18n.t("agentTeam." + key);
async function current() {
  if (workspace.get().busy) throw Error(t("changed"));
  await workspace.load(t("defaultRole"));
  const state = workspace.get();
  if (!state.record || state.busy || state.error)
    throw Error(state.error || t("changed"));
  return state.record.data;
}

export function memberTargets(
  book: Book,
  projects: ProjectRef[],
): MemberTarget[] {
  return book.people.flatMap((p) =>
    projects.flatMap((project) => {
      const link = validBinding(p, project);
      if (!link) return [];
      const target = {
        member: p.id,
        name: p.name,
        project: project.id,
        projectName: project.name,
        path: link.path,
        space: link.space,
        tool: p.tool,
        machine: p.machine ? "remote:" + p.machine.id : "local",
        host: p.machine?.name || t("local"),
        session: p.machine?.session,
      };
      const options = provider(p.tool, !!p.machine);
      return [
        ...(p.tool !== "custom_acp" ? [{ ...target, native: false }] : []),
        ...(options.native ? [{ ...target, native: true }] : []),
      ];
    }),
  );
}
export async function list() {
  return memberTargets(await current(), await getProjects());
}

export async function prepare(
  target: MemberTarget,
  body: string,
  id: string,
  previous?: string,
  failedRequests: readonly string[] = [],
) {
  const book = await current();
  const projects = await getProjects();
  const project = projects.find((p) => p.id === target.project);
  const person = book.people.find((p) => p.id === target.member);
  if (
    !project ||
    !person ||
    !memberTargets(book, projects).some(
      (b) => bindingKey(b) === bindingKey(target),
    ) ||
    book.runs.some((r) => r.id === id)
  )
    throw Error(t("changed"));
  const prior = previous ? book.runs.find((r) => r.id === previous) : undefined;
  const thread = prior
    ? book.threads.find((th) => th.id === prior.thread)
    : undefined;
  // A failed continuation may already have appended its message. Do not
  // resume through messages from a different attempt or manual conversation.
  const priorIndex =
    thread?.messages.findIndex((m) => m.id === prior?.message) ?? -1;
  const allowedTail = new Set(
    book.runs
      .filter((r) => r.thread === thread?.id && failedRequests.includes(r.id))
      .map((r) => r.message),
  );
  if (
    previous &&
    (!thread ||
      thread.native ||
      thread.handoffAt ||
      priorIndex < 0 ||
      thread.messages
        .slice(priorIndex + 1)
        .some((m) => !allowedTail.has(m.id)) ||
      !previousTarget(thread, person, target.path))
  )
    throw Error(t("previousContext"));
  const input: Request = {
    people: [person],
    project,
    owner: person.id,
    body,
    options: defaultOptions,
    thread,
    task: true,
    turn: id,
    workflowRequest: id,
    native: target.native,
  };
  const prompt = plan(input, t)[0].prompt;
  return { prompt, send: () => dispatch(input, t) };
}

export async function evidence(id: string) {
  const book = await current();
  const run = book.runs.find((r) => r.id === id);
  if (!run) throw Error(t("unknown"));
  const message = book.threads
    .find((th) => th.id === run.thread)
    ?.messages.find((m) => m.id === run.message);
  return [
    t(run.state),
    ...run.notes,
    ...(message?.deliveries.map((d) => d.answer || d.warning) || []),
  ]
    .filter(Boolean)
    .join("\n");
}
