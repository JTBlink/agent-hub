import type { HerdrPane } from "../../../integrations/herdr/contracts";
import { herdrState } from "./herdrControlApi";

export type SidebarAgent = HerdrPane & {
  source?: {
    session: string;
    core: boolean;
    label?: string;
    space: string;
    tab?: string;
  };
};

// Codex blinks the activity marker while an approval or question needs input.
const actionRequired = /^(?:\[\s*[!.]\s*\]\s*)?Action Required$/;

function codexTitleParts(agent: HerdrPane) {
  return agent.agent === "codex"
    ? (agent.title ?? agent.name ?? "").split("|").map((part) => part.trim())
    : [];
}

function hasCodexAttention(agent: HerdrPane) {
  return codexTitleParts(agent).some((part) => actionRequired.test(part));
}

export function agentNeedsAttention(agent: HerdrPane) {
  return (
    (agent.display_status ?? agent.agent_status) === "blocked" ||
    hasCodexAttention(agent)
  );
}

export function agentRuntimeState(agent: HerdrPane) {
  return herdrState(
    agent.display_status ?? agent.agent_status,
    agent.attention_kind,
  );
}

export function agentDisplayState(agent: HerdrPane) {
  if (
    (agent.display_status ?? agent.agent_status) !== "blocked" &&
    hasCodexAttention(agent)
  )
    return "attention";
  return agentRuntimeState(agent);
}

export function agentDetail(agent: HerdrPane, tab?: string) {
  const candidates = hasCodexAttention(agent)
    ? [
        agent.pane_title,
        tab,
        codexTitleParts(agent)
          .filter((part) => !actionRequired.test(part))
          .join(" | "),
        agent.name,
      ]
    : [agent.title, agent.name, tab];
  for (const value of candidates) {
    const title = (value ?? "")
      .replace(
        /^(?:\[ [!.] \]\s*|[✦✧⏳✋\u2800-\u28ff]\uFE0F?\s*[-·•]?\s*)+/u,
        "",
      )
      .trim();
    if (
      title &&
      !/^(?:[~/]|[A-Za-z]:[\\/])/.test(title) &&
      !title.includes("@") &&
      !/^\d+$/.test(title) &&
      (agent.agent !== "codex" ||
        !title.split("|").some((part) => actionRequired.test(part.trim()))) &&
      title.toLowerCase() !== agent.agent?.toLowerCase()
    )
      return title;
  }
  return "";
}
