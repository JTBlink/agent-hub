import { providerName, sessionModelName, type TraceRow } from "./model";

interface Usage {
  sessions: number;
  tokens: number;
  input: number;
  output: number;
  splitSessions: number;
  cacheRead: number;
  cacheInput: number;
  cacheSessions: number;
}

interface UsageGroup extends Usage {
  id: string;
  provider: string | null;
  model: string | null;
}

function emptyUsage(): Usage {
  return {
    sessions: 0,
    tokens: 0,
    input: 0,
    output: 0,
    splitSessions: 0,
    cacheRead: 0,
    cacheInput: 0,
    cacheSessions: 0,
  };
}

function addUsage(target: Usage, row: TraceRow) {
  target.sessions += 1;
  target.tokens += row.counts.tokens;
  const usage = row.session.token_usage;
  if (!usage) return;
  target.splitSessions += 1;
  target.input += usage.input;
  target.output += usage.output;
  if (usage.cached_input != null) {
    target.cacheSessions += 1;
    target.cacheRead += usage.cached_input;
    target.cacheInput += usage.input;
  }
}

function addGroup(
  groups: Map<string, UsageGroup>,
  provider: string | null,
  model: string | null,
  row: TraceRow,
  modelIdentity?: readonly [string | null, string | null],
) {
  const id = JSON.stringify([row.session.provider ?? null, modelIdentity]);
  let group = groups.get(id);
  if (!group) {
    group = { ...emptyUsage(), id, provider, model };
    groups.set(id, group);
  }
  addUsage(group, row);
}

export function analyzeUsage(rows: readonly TraceRow[]) {
  const total = emptyUsage();
  const providers = new Map<string, UsageGroup>();
  const models = new Map<string, UsageGroup>();
  for (const row of rows) {
    const provider = providerName(row.session.provider) ?? null;
    const model = sessionModelName(row.session);
    addUsage(total, row);
    addGroup(providers, provider, null, row);
    addGroup(models, provider, model, row, [
      row.session.model,
      row.session.effort?.toLowerCase() ?? null,
    ]);
  }
  const byTokens = (a: UsageGroup, b: UsageGroup) =>
    b.tokens - a.tokens || a.id.localeCompare(b.id);
  return {
    total,
    providers: Array.from(providers.values()).sort(byTokens),
    models: Array.from(models.values()).sort(byTokens),
    highest: rows
      .filter((row) => row.counts.tokens > 0)
      .sort((a, b) => b.counts.tokens - a.counts.tokens)
      .slice(0, 5),
  };
}
