import { useEffect, useState } from "react";
import { getHerdrSnapshot } from "@app/herdr";
import {
  HERDR_CORE_VERSION,
  sameHerdrPane,
} from "../integrations/herdr/contracts";
import { readSidebarBinding } from "../lib/agentSidebarBindings";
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
  result: AgentSidebarLaunchResult | undefined,
  busy: boolean,
) {
  const [tab, setTab] = useState<Tab>("actions");
  const [view, setView] = useState<TerminalView>();
  const [session, setSession] = useState<AgentSidebarTerminalSession>();
  const [finished, setFinished] = useState(false);
  const [agent, setAgent] = useState(target?.agent);

  if (target?.agent !== agent) {
    setAgent(target?.agent);
    if (tab === "terminal" && view && target?.agent !== view.target.agent)
      setTab("actions");
  }

  const matches = !!view && view.target.key === target?.key;
  const attachment =
    view?.attachment && ((matches && result?.attachment) || view.attachment);
  const direct = matches && !attachment;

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
        const conversation = result ?? readSidebarBinding(target);
        setView({ target, attachment: conversation?.attachment, attempt: 0 });
        setSession(undefined);
        setFinished(false);
      }
    }
    setTab(next);
  };
  const finish = () => {
    setSession(undefined);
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
    direct,
    session: direct ? session : undefined,
    finished,
    finish,
    restart,
    retryAttachment,
    onReady: (control: AgentSidebarTerminalSession | null) => {
      if (!control) return;
      setFinished(false);
      if (!view?.attachment) setSession(control);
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
      () => {
        /* Allow retrying the same attachment if Core is unavailable. */
      },
    );
    return () => {
      current = false;
    };
  }, [attachment, verify]);

  return !!attachment && attachment !== closed;
}
