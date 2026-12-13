import type { Agent, Counts, Session, TokenUsage } from "./api";

export const millisecondsPerDay = 86_400_000;

export function localDay(timestamp: number): number {
  const date = new Date(timestamp);
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) /
    millisecondsPerDay
  );
}

export const ranges = [7, 30, 90, 365] as const;
export const agents = ["codex", "claude"] as const;
export const agentNames: Record<Agent, string> = {
  codex: "Codex",
  claude: "Claude Code",
};
export function recordedProvider(session: Session) {
  const provider = session.provider?.trim();
  switch (provider?.toLowerCase()) {
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic";
    // Claude Code records a gateway set through its base URL as customEndpoint.
    case "customendpoint":
      return "custom";
    default:
      return provider || undefined;
  }
}

export function sessionProviderName(session: Session, logSource: string) {
  return (
    recordedProvider(session) ?? agentLogSourceName(session.agent, logSource)
  );
}

export function agentLogSourceName(agent: Agent, logSource: string) {
  return logSource ? `${agentNames[agent]} · ${logSource}` : agentNames[agent];
}

export function effortName(effort: string) {
  return effort.toLowerCase() === "xhigh"
    ? "XHigh"
    : effort.charAt(0).toUpperCase() + effort.slice(1);
}

export function sessionEffort(session: Session) {
  return session.effort?.trim().toLowerCase() || null;
}

export const defaultSessionEffort = "default";

export function effortForUsage(session: Session) {
  return sessionEffort(session) ?? defaultSessionEffort;
}

export function sessionModelName(session: Session) {
  const effort = sessionEffort(session);
  return session.model && effort
    ? `${session.model} · ${effortName(effort)}`
    : session.model;
}

export const traceMetrics = [
  "tokens",
  "sessions",
  "messages",
  "toolCalls",
] as const;
export type TraceMetric = (typeof traceMetrics)[number];

export function traceMetricLabel(metric: TraceMetric) {
  return metric === "tokens" ? "traces.tokenUsage" : `traces.${metric}`;
}

export interface ActivityPeriod extends Record<Agent, number> {
  from: number;
  to: number;
}

function startOfWeek(day: number) {
  // The Unix epoch started on a Thursday. Calendar weeks start on Monday.
  return day - ((((day + 3) % 7) + 7) % 7);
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

function usageInRange(
  session: Session,
  start: number,
  today: number,
  tokens: number,
): TokenUsage | null {
  if (tokens === 0) return null;
  // Older cached summaries only have lifetime splits. Reuse one if every
  // recorded token falls in the selected window.
  const lifetime = session.token_usage;
  if (lifetime && lifetime.input + lifetime.output === tokens) return lifetime;
  const usage: TokenUsage = { input: 0, output: 0, cached_input: 0 };
  for (const [day, value] of session.daily_token_usage ?? []) {
    if (day < start || day > today) continue;
    usage.input += value.input;
    usage.output += value.output;
    usage.cached_input =
      usage.cached_input == null || value.cached_input == null
        ? null
        : usage.cached_input + value.cached_input;
  }
  return usage.input + usage.output === tokens ? usage : null;
}

export interface TraceRow {
  session: Session;
  counts: Counts;
  usage: TokenUsage | null;
  activeDays: number;
}

export interface TraceDateRange {
  start: number;
  end: number;
}

export function summarizeTraces(
  sessions: readonly Session[],
  days: (typeof ranges)[number],
  agent: Agent | "all",
  search: string,
  now: number,
  logSource = "",
) {
  const today = localDay(now);
  const start = today - days + 1;
  const step = days === 365 ? 7 : 1;
  const emptySeries = (): { periods: ActivityPeriod[]; total: number } => ({
    periods: Array.from({ length: Math.ceil(days / step) }, (_, index) => ({
      from: start + index * step,
      to: Math.min(start + (index + 1) * step - 1, today),
      codex: 0,
      claude: 0,
    })),
    total: 0,
  });
  const trends = {
    sessions: emptySeries(),
    messages: emptySeries(),
    toolCalls: emptySeries(),
    tokens: emptySeries(),
  };
  const firstWeek = startOfWeek(start);
  const weeklyTokens: ActivityPeriod[] = Array.from(
    { length: Math.ceil((today - firstWeek + 1) / 7) },
    (_, index) => ({
      from: Math.max(start, firstWeek + index * 7),
      to: Math.min(today, firstWeek + index * 7 + 6),
      codex: 0,
      claude: 0,
    }),
  );
  const periodIndex = (day: number) =>
    day >= start && day <= today ? Math.floor((day - start) / step) : null;
  const increment = (
    metric: TraceMetric,
    index: number,
    agent: Agent,
    value: number,
  ) => {
    trends[metric].periods[index][agent] += value;
    trends[metric].total += value;
  };
  const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const rows: TraceRow[] = [];
  let periodToolErrors = 0;
  for (const session of sessions) {
    if (agent !== "all" && agent !== session.agent) continue;
    if (terms.length) {
      const fields = [
        session.title,
        session.folder,
        session.branch,
        sessionModelName(session),
        sessionProviderName(session, logSource),
        agentNames[session.agent],
      ]
        .join(" ")
        .toLocaleLowerCase();
      if (!terms.every((term) => fields.includes(term))) continue;
    }
    const activeDays = new Set<number>();
    const counts = blankCounts();
    for (const [day, activity] of session.activity) {
      const index = periodIndex(day);
      if (index === null) continue;
      if (
        activity.messages ||
        activity.tools ||
        activity.errors ||
        activity.tokens
      ) {
        activeDays.add(day);
      }
      add(counts, activity);
      increment("messages", index, session.agent, activity.messages);
      increment("toolCalls", index, session.agent, activity.tools);
      increment("tokens", index, session.agent, activity.tokens);
      weeklyTokens[Math.floor((day - firstWeek) / 7)][session.agent] +=
        activity.tokens;
      periodToolErrors += activity.errors;
    }
    for (const [day, hours] of session.hourly_activity ?? []) {
      if (hours > 0 && periodIndex(day) !== null) activeDays.add(day);
    }
    const lastDay = localDay(session.updated_at);
    if (periodIndex(lastDay) !== null) activeDays.add(lastDay);
    if (activeDays.size === 0) continue;
    const activePeriods = new Set(
      Array.from(activeDays, (day) => Math.floor((day - start) / step)),
    );
    for (const index of activePeriods)
      trends.sessions.periods[index][session.agent] += 1;
    rows.push({
      session,
      counts,
      usage: usageInRange(session, start, today, counts.tokens),
      activeDays: activeDays.size,
    });
  }
  trends.sessions.total = rows.length;
  rows.sort(
    (left, right) => right.session.updated_at - left.session.updated_at,
  );
  return {
    dateRange: { start, end: today },
    trends,
    rows,
    periodToolErrors,
    weeklyTokens,
  };
}
