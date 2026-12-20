import { useEffect, useState } from "react";
import { getErrorKind } from "../lib/error";
import { getHerdrSnapshot } from "@app/herdr";
import {
  HERDR_CORE_VERSION,
  sameHerdrPane,
} from "../integrations/herdr/contracts";
import {
  readSidebarBinding,
  saveSidebarBinding,
  SIDEBAR_SESSION,
} from "../lib/agentSidebarBindings";
import type {
  AgentSidebarLaunchResult,
  AgentSidebarTerminalSession,
  AgentSidebarTerminalTarget,
} from "../lib/agentSidebarLaunch";

type Tab = "actions" | "terminal";
interface TerminalView {
  target: AgentSidebarTerminalTarget;
  attachment?: AgentSidebarLaunchResult["attachment"];
  attempt: number;
}

export function useAgentSidebarTerminal(
  target: AgentSidebarTerminalTarget | undefined,
  busy: boolean,
) {
  const [tab, setTab] = useState<Tab>("actions");
  const [view, setView] = useState<TerminalView>();
  const [nativeSessionId, setNativeSessionId] = useState<string>();
  const [finished, setFinished] = useState(false);
  const [agent, setAgent] = useState(target?.agent);

  if (target?.agent !== agent) {
    setAgent(target?.agent);
    if (tab === "terminal" && view && target?.agent !== view.target.agent)
      setTab("actions");
  }

  const matches = !!view && view.target.key === target?.key;
  const attachment = view?.attachment;

  const retryAttachment = useAttachmentRetry(
    attachment,
    finished && matches && tab === "terminal",
  );
  const selectTab = (next: Tab) => {
    if (next === "terminal" && !matches) {
      if (busy) return;
      if (target) {
        // Opening the terminal before the first post-reload send must attach
        // the same saved pane. Core checks the checkout and identity on attach.
        const conversation = readSidebarBinding(target, SIDEBAR_SESSION);
        setView({ target, attachment: conversation?.attachment, attempt: 0 });
        setNativeSessionId(undefined);
        setFinished(false);
      }
    }
    setTab(next);
  };
  const finish = () => {
    setNativeSessionId(undefined);
    setFinished(true);
  };
  const restart = () => {
    setFinished(false);
    setView(
      (current) =>
        current && {
          ...current,
          attachment: retryAttachment ? attachment : undefined,
          attempt: current.attempt + 1,
        },
    );
  };

  return {
    tab,
    selectTab,
    matches,
    target: view?.target,
    attachment,
    paneKey:
      view &&
      JSON.stringify([
        view.target.key,
        view.attempt,
        attachment?.target.pane_id,
        attachment?.target.terminal_id,
      ]),
    nativeSessionId: matches ? nativeSessionId : undefined,
    finished,
    finish,
    restart,
    retryAttachment,
    onReady: (control: AgentSidebarTerminalSession | null) => {
      if (!control) return;
      setFinished(false);
      if (!view || view.attachment) return;
      const core = control.coreTerminal;
      if (!core) {
        setNativeSessionId(control.sessionId);
        return;
      }
      if (core.session !== SIDEBAR_SESSION || !core.workspace_id) return;
      const { key, projectId, path } = view.target;
      saveSidebarBinding(key, {
        warning: null,
        attachment: {
          project_id: projectId,
          path,
          target: {
            session: core.session,
            workspace_id: core.workspace_id,
            pane_id: core.pane_id,
            terminal_id: core.terminal_id,
            revision: 0,
            agent_session: null,
          },
        },
      });
    },
  };
}

function useAttachmentRetry(
  attachment: TerminalView["attachment"],
  verify: boolean,
) {
  const [closed, setClosed] = useState<typeof attachment>();
  useEffect(() => {
    if (!verify || !attachment) return;
    let current = true;
    const saved = attachment.target;
    // An attach error alone does not prove that starting another Agent is safe.
    void getHerdrSnapshot(saved.session).then(
      (snapshot) => {
        if (
          current &&
          snapshot.version === HERDR_CORE_VERSION &&
          !snapshot.panes.some((pane) => sameHerdrPane(saved, pane))
        ) {
          setClosed(attachment);
        }
      },
      (error) => {
        // A deleted session or uninstalled Core needs an explicit fresh launch.
        // Temporary RPC failures must keep the original terminal retryable.
        if (current && getErrorKind(error) === "not_found")
          setClosed(attachment);
      },
    );
    return () => {
      current = false;
    };
  }, [attachment, verify]);

  return !!attachment && attachment !== closed;
}
