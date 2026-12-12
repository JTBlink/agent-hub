import { useState } from "react";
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

  const matches = !!view && view.target.key === target?.key;
  const attachment =
    view?.attachment && ((matches && result?.attachment) || view.attachment);
  const direct = matches && !attachment;

  const selectTab = (next: Tab) => {
    if (next === "terminal" && !matches) {
      if (busy) return;
      setView(target && { target, attachment: result?.attachment, attempt: 0 });
      setSession(undefined);
      setFinished(false);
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
      (current) => current && { ...current, attempt: current.attempt + 1 },
    );
  };

  return {
    tab,
    selectTab,
    target: view?.target,
    attachment,
    paneKey: view && JSON.stringify([view.target.key, view.attempt]),
    direct,
    session: direct ? session : undefined,
    finished,
    finish,
    restart,
    onReady: (control: AgentSidebarTerminalSession | null) => {
      if (control && !view?.attachment) setSession(control);
    },
  };
}
