import { lazy, Suspense, useId, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { loadWorkspaceChat } from "@app/agent-team";
import {
  isHerdrCoreTarget,
  sameHerdrPane,
} from "../../integrations/herdr/contracts";
import type { TerminalTab } from "../../lib/terminalLayout";
import type { Project } from "../../lib/tauri";
import { ConversationModes } from "../ConversationModes";
import type { PaneControl } from "./TerminalPane";

const WorkspaceChat = loadWorkspaceChat && lazy(loadWorkspaceChat);

type View = {
  key: string;
  client: string;
  open: boolean;
  draft: import("../../features/agent-team/paneConversation").WorkspacePane["draft"];
};

export function usePaneChat(
  tabs: TerminalTab[],
  tab: TerminalTab | undefined,
  projects: Project[],
  controls: RefObject<Map<string, PaneControl>>,
) {
  const pane = tab?.activePane;
  const live =
    tab && !tab.development && !tab.scriptPath && !tab.nativeTask
      ? tab.corePaneAppearance?.[tab.activePane]
      : undefined;
  const project = projects.find((p) => p.id === tab?.projectId);
  return useConversationView({
    scope: tab?.id,
    pane,
    target: live?.target,
    tool: live?.agent,
    project: project && { ...project, path: tab?.worktreePath ?? project.path },
    getControl: () => (pane ? controls.current.get(pane) : undefined),
    retained: (id) => tabs.some((item) => item.panes.includes(id)),
  });
}

export function useConversationView({
  scope,
  pane,
  target,
  tool,
  project,
  getControl,
  retained,
}: {
  scope?: string;
  pane?: string;
  target?: import("../../integrations/herdr/contracts").HerdrTarget;
  tool?: string | null;
  project?: Pick<Project, "id" | "name" | "path">;
  getControl: () => PaneControl | null | undefined;
  retained: (id: string) => boolean;
}) {
  const id = useId();
  const { t } = useTranslation();
  const [views, update] = useState<Record<string, View>>({});
  const stale = Object.keys(views).filter((pane) => !retained(pane));
  if (stale.length) {
    const next = { ...views };
    for (const pane of stale) delete next[pane];
    update(next);
  }
  if (
    !WorkspaceChat ||
    !pane ||
    !project ||
    !target ||
    !isHerdrCoreTarget(target) ||
    (tool !== "codex" && tool !== "claude")
  )
    return;
  const { path } = project;
  const key = JSON.stringify([
    scope,
    pane,
    project.id,
    path,
    target.session,
    target.pane_id,
    target.terminal_id,
    tool,
    target.agent_session,
  ]);
  const selected = views[pane];
  const client =
    selected?.key === key && selected.open ? selected.client : undefined;
  const change = (terminal: boolean) => {
    if (terminal) {
      update((old) => ({ ...old, [pane]: { ...old[pane], open: false } }));
      return;
    }
    const control = getControl();
    const binding = control?.coreTerminal ?? control?.herdrTarget;
    if (
      control &&
      binding &&
      target &&
      binding.session === target.session &&
      sameHerdrPane(binding, target)
    )
      update((old) => ({
        ...old,
        [pane]: {
          key,
          client: control.sessionId,
          open: true,
          draft:
            selected?.key === key && selected.client === control.sessionId
              ? selected.draft
              : { current: undefined },
        },
      }));
  };
  return {
    id,
    modes: (
      <ConversationModes id={id} terminal={!client} viewTerminal={change} />
    ),
    content: client && selected && (
      <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
        <WorkspaceChat
          draft={selected.draft}
          key={key}
          client={client}
          project={{ id: project.id, name: project.name, path }}
          target={target}
          tool={tool}
          back={() => change(true)}
        />
      </Suspense>
    ),
  };
}
