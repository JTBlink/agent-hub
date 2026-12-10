import type { Agent } from "./api";
import {
  effortForUsage,
  recordedProvider,
  sessionEffort,
  sessionModelName,
  type TraceRow,
} from "./model";

export interface Usage {
  sessions: number;
  tokens: number;
  input: number;
  output: number;
  splitSessions: number;
  cacheRead: number;
  cacheInput: number;
  cacheSessions: number;
}

export interface UsageGroup extends Usage {
  id: string;
  provider: string | null;
  logAgent: Agent | null;
  model: string | null;
}

export function tokenCacheHitRate({
  cacheRead,
  cacheInput,
}: Pick<Usage, "cacheRead" | "cacheInput">) {
  return cacheInput > 0 ? cacheRead / cacheInput : null;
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
  const usage = row.usage;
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
  const logAgent = provider === null ? row.session.agent : null;
  const id = JSON.stringify([provider, logAgent, modelIdentity]);
  let group = groups.get(id);
  if (!group) {
    group = { ...emptyUsage(), id, provider, logAgent, model };
    groups.set(id, group);
  }
  addUsage(group, row);
}

export const modelFamilies = ["gpt", "claude", "other", "unknown"] as const;
export type ModelFamily = (typeof modelFamilies)[number];

function modelFamily(model: string | null): ModelFamily {
  const name = model?.trim().toLowerCase().split("/").at(-1);
  if (!name) return "unknown";
  if (/^gpt(?:[-_.]|\d|$)/.test(name)) return "gpt";
  if (/^claude(?:[-_.]|\d|$)/.test(name)) return "claude";
  return "other";
}

export function modelUsageFamily(row: TraceRow): ModelFamily | null {
  const family = modelFamily(row.session.model);
  return family === "unknown" &&
    row.counts.tokens === 0 &&
    !sessionEffort(row.session)
    ? null
    : family;
}

export function analyzeUsage(rows: readonly TraceRow[]) {
  const total = emptyUsage();
  const modelTotal = emptyUsage();
  const providers = new Map<string, UsageGroup>();
  const models = new Map<string, UsageGroup>();
  const modelTokens = new Map<string | null, number>();
  const families = new Map<ModelFamily, Usage>();
  const efforts = new Map<string, Usage>();
  for (const row of rows) {
    const provider = recordedProvider(row.session) ?? null;
    addUsage(total, row);
    addGroup(providers, provider, null, row);
    if (row.counts.tokens > 0) {
      const model = row.session.model?.trim() || null;
      modelTokens.set(model, (modelTokens.get(model) ?? 0) + row.counts.tokens);
    }
    const family = modelUsageFamily(row);
    if (family === null) continue;
    addUsage(modelTotal, row);
    const effort = effortForUsage(row.session);
    const familyUsage = families.get(family) ?? emptyUsage();
    const effortUsage = efforts.get(effort) ?? emptyUsage();
    addUsage(familyUsage, row);
    addUsage(effortUsage, row);
    families.set(family, familyUsage);
    efforts.set(effort, effortUsage);
    addGroup(models, provider, sessionModelName(row.session), row, [
      row.session.model,
      sessionEffort(row.session),
    ]);
  }
  const byTokens = (a: UsageGroup, b: UsageGroup) =>
    b.tokens - a.tokens || a.id.localeCompare(b.id);
  return {
    total,
    modelTotal,
    families,
    efforts: Array.from(efforts, ([effort, usage]) => ({
      effort,
      ...usage,
    })).sort((a, b) => b.tokens - a.tokens),
    providers: Array.from(providers.values()).sort(byTokens),
    models: Array.from(models.values()).sort(byTokens),
    topModels: Array.from(modelTokens, ([model, tokens]) => ({ model, tokens }))
      .sort(
        (a, b) =>
          b.tokens - a.tokens || (a.model ?? "").localeCompare(b.model ?? ""),
      )
      .slice(0, 5),
    highest: rows
      .filter((row) => row.counts.tokens > 0)
      .sort((a, b) => b.counts.tokens - a.counts.tokens)
      .slice(0, 5),
  };
}

export type UsageAnalysis = ReturnType<typeof analyzeUsage>;
