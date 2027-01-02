import {
  herdrDirectoryKey,
  sameHerdrPane,
  type HerdrTarget,
} from "../../integrations/herdr/contracts";
import type { Book, ProjectRef } from "./model";

export type PaneDraft = {
  session: string;
  body: string;
  pending?: boolean;
  error?: string;
  images: import("../../lib/deliveryImages").DraftImage[];
};
export type WorkspacePane = {
  draft: {
    current: PaneDraft | undefined;
    notify?: (value: PaneDraft) => void;
  };
  client: string;
  project: ProjectRef;
  target: HerdrTarget;
  tool: "codex" | "claude";
  back: () => void;
};

// A checkout or a tab title alone cannot identify a conversation. A group or task
// may own the same kind of terminal, but must never become an implicit direct chat.
export function paneConversation(book: Book, pane: WorkspacePane) {
  const { project, target, tool } = pane;
  for (const thread of book.threads) {
    if (thread.native) continue;
    const deliveries = thread.messages.flatMap((m) => m.deliveries).reverse();
    const binding = deliveries.find(
      (d) =>
        d.target &&
        "local" in d.target &&
        d.target.local.target.session === target.session &&
        sameHerdrPane(d.target.local.target, target),
    );
    if (!binding) continue;
    const person = book.people.find((p) => p.id === thread.owner);
    const local =
      binding.target && "local" in binding.target && binding.target.local;
    const last = deliveries[0];
    if (
      thread.projectId !== project.id ||
      !person ||
      person.machine ||
      person.tool !== tool ||
      binding.member !== person.id ||
      binding.tool !== tool ||
      binding.machine ||
      !local ||
      local.project_id !== project.id ||
      herdrDirectoryKey(local.path) !== herdrDirectoryKey(project.path) ||
      herdrDirectoryKey(binding.path) !== herdrDirectoryKey(project.path) ||
      (last !== binding && last?.state !== "sending") ||
      book.runs.some((r) => r.thread === thread.id)
    )
      return "unavailable";
    return { person, thread };
  }
}
