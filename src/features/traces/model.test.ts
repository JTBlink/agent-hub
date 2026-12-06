import { expect, it } from "vitest";
import type { Session } from "./api";
import { millisecondsPerDay, summarizeTraces } from "./model";

const day = 700;
const now = day * millisecondsPerDay + 60_000;
const counts = { messages: 3, tokens: 100, tools: 2, errors: 1 };
const codex: Session = {
  id: "codex",
  title: "Check dashboard",
  folder: "~/workspace/example",
  branch: "main",
  model: "demo-model",
  agent: "codex",
  updated_at: now,
  totals: { messages: 12, tokens: 400, tools: 8, errors: 4 },
  token_usage: { input: 360, output: 40, cached_input: 250 },
  daily_token_usage: [
    [699, { input: 90, output: 10, cached_input: 80 }],
    [700, { input: 70, output: 30, cached_input: 50 }],
  ],
  activity: [
    [598, counts],
    [699, counts],
    [700, counts],
  ],
};

it("uses the same selected UTC activity for the session rows and every trend", () => {
  const claude = { ...codex, id: "claude", agent: "claude" as const };
  const unrelated = { ...codex, id: "other", folder: "~/other", model: "demo" };
  const result = summarizeTraces(
    [claude, codex, unrelated],
    7,
    "codex",
    "example MODEL",
    now,
  );
  expect(result.rows.map(({ session }) => session.id)).toEqual(["codex"]);
  expect(result.rows[0].counts).toEqual({
    messages: 6,
    tokens: 200,
    tools: 4,
    errors: 2,
  });
  expect(result.rows[0].usage).toEqual({
    input: 160,
    output: 40,
    cached_input: 130,
  });
  expect(result.trends.messages.total).toBe(6);
  expect(result.trends.tokens.total).toBe(200);
  expect(result.trends.toolCalls.total).toBe(4);
  expect(result.trends.sessions.total).toBe(1);
  expect(result.trends.sessions.periods.at(-2)?.codex).toBe(1);
  expect(result.trends.sessions.periods.at(-1)?.codex).toBe(1);
  expect(result.periodToolErrors).toBe(2);
  expect(result.trends.messages.periods.at(-2)).toMatchObject({
    from: 699,
    to: 699,
    codex: 3,
    claude: 0,
  });
  expect(result.trends.messages.periods.at(-1)).toMatchObject({
    from: 700,
    to: 700,
    codex: 3,
    claude: 0,
  });
});

it("keeps period totals when legacy or incomplete logs lack a matching token split", () => {
  const legacy = { ...codex, daily_token_usage: undefined };
  const row = summarizeTraces([legacy], 7, "all", "", now).rows[0];
  expect(row.counts.tokens).toBe(200);
  expect(row.usage).toBeNull();
  const incomplete = {
    ...codex,
    daily_token_usage: codex.daily_token_usage?.slice(0, 1),
  };
  expect(
    summarizeTraces([incomplete], 7, "all", "", now).rows[0].usage,
  ).toBeNull();
});

it("excludes activity before the first selected UTC date from the list and chart", () => {
  const recent = {
    ...codex,
    updated_at: now - 7 * millisecondsPerDay + 1,
    activity: [[693, counts] as [number, typeof counts]],
  };
  const earlier = {
    ...recent,
    id: "earlier",
    updated_at: recent.updated_at - 2,
  };
  const result = summarizeTraces([earlier, recent], 7, "all", "", now);
  expect(result.rows).toHaveLength(0);
  expect(result.trends.messages.total).toBe(0);
  expect(result.trends.sessions.total).toBe(0);
});

it("preserves the entire selected year when grouping the chart into weeks", () => {
  const result = summarizeTraces([codex], 365, "all", "", now);
  const { periods } = result.trends.messages;
  expect(periods).toHaveLength(53);
  expect(periods[0].from).toBe(336);
  expect(periods.at(-1)?.to).toBe(700);
  expect(periods.reduce((sum, period) => sum + period.codex, 0)).toBe(9);
  expect(result.trends.sessions.total).toBe(1);
});
