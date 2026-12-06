import type { Agent, Counts, Session } from "./api";

export const millisecondsPerDay = 86_400_000;
export const ranges = [7, 30, 90, 365] as const;
export const agents = ["codex", "claude"] as const;
export const agentNames: Record<Agent, string> = {
  codex: "Codex",
  claude: "Claude Code",
};
export const agentColors: Record<Agent, string> = {
  codex: "bg-accent",
  claude: "bg-warning",
};

export function providerName(provider: Session["provider"]) {
  switch (provider?.toLowerCase()) {
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic";
    default:
      return provider;
  }
}

export function sessionModelName(session: Session) {
  if (!session.model || !session.effort) return session.model;
  const effort =
    session.effort.toLowerCase() === "xhigh"
      ? "XHigh"
      : session.effort[0].toUpperCase() + session.effort.slice(1);
  return `${session.model} · ${effort}`;
}

export interface ActivityPeriod extends Record<Agent, number> {
  from: number;
  to: number;
}

function blankCounts(): Counts {
  return { messages: 0, tools: 0, errors: 0, tokens: 0 };
}

function add(total: Counts, counts: Counts) {
  total.messages += counts.messages;
  total.tools += counts.tools;
  total.errors += counts.errors;
  total.tokens += counts.tokens;
}

export function summarizeTraces(
  sessions: readonly Session[],
  days: (typeof ranges)[number],
  agent: Agent | "all",
  search: string,
  now: number,
) {
  const today = Math.floor(now / millisecondsPerDay);
  const since = now - days * millisecondsPerDay;
  const start = today - days + 1;
  const step = days === 365 ? 7 : 1;
  const periods: ActivityPeriod[] = Array.from(
    { length: Math.ceil(days / step) },
    (_, index) => ({
      from: start + index * step,
      to: Math.min(start + (index + 1) * step - 1, today),
      codex: 0,
      claude: 0,
    }),
  );
  const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const totals = blankCounts();
  const rows = [];
  let chartMessages = 0;
  for (const session of sessions) {
    if (agent !== "all" && agent !== session.agent) continue;
    for (const [day, activity] of session.activity) {
      if (day < start || day > today) continue;
      periods[Math.floor((day - start) / step)][session.agent] +=
        activity.messages;
      chartMessages += activity.messages;
    }
    if (session.updated_at < since) continue;
    if (terms.length) {
      const fields = [
        session.title,
        session.folder,
        session.branch,
        sessionModelName(session),
        providerName(session.provider),
        agentNames[session.agent],
      ]
        .join(" ")
        .toLocaleLowerCase();
      if (!terms.every((term) => fields.includes(term))) continue;
    }
    const counts = session.totals ?? blankCounts();
    if (!session.totals) {
      for (const [, activity] of session.activity) add(counts, activity);
    }
    add(totals, counts);
    rows.push({ session, counts });
  }
  rows.sort(
    (left, right) => right.session.updated_at - left.session.updated_at,
  );
  return { periods, rows, totals, chartMessages };
}

export type TraceRow = ReturnType<typeof summarizeTraces>["rows"][number];
