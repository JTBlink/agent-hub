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
  const id = useId();
  const { t } = useTranslation();
  const [views, update] = useState<Record<string, View>>({});
  const stale = Object.keys(views).filter(
    (pane) => !tabs.some((item) => item.panes.includes(pane)),
  );
  if (stale.length) {
    const next = { ...views };
    for (const pane of stale) delete next[pane];
    update(next);
  }
  if (
    !WorkspaceChat ||
    !tab ||
    tab.development ||
    tab.scriptPath ||
    tab.nativeTask
  )
    return;
  const pane = tab.activePane;
  const live = tab.corePaneAppearance?.[pane];
  const target = live?.target;
  const tool = live?.agent;
  if (
    !target ||
    !isHerdrCoreTarget(target) ||
    (tool !== "codex" && tool !== "claude")
  )
    return;
  const project = projects.find((p) => p.id === tab.projectId);
  if (!project) return;
  const path = tab.worktreePath ?? project.path;
  const key = JSON.stringify([
    tab.id,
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
  function change(terminal: boolean) {
    if (terminal) {
      update((old) => ({ ...old, [pane]: { ...old[pane], open: false } }));
      return;
    }
    const control = controls.current.get(pane);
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
  }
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
