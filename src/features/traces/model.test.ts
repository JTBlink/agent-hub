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
  activity: [
    [598, counts],
    [699, counts],
    [700, counts],
  ],
};

it("counts lifetime usage for matching sessions and charts the Agent's dated activity", () => {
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
  expect(result.totals).toEqual(codex.totals);
  expect(result.chartMessages).toBe(12);
  expect(result.periods.at(-2)).toMatchObject({
    from: 699,
    to: 699,
    codex: 6,
    claude: 0,
  });
  expect(result.periods.at(-1)).toMatchObject({
    from: 700,
    to: 700,
    codex: 6,
    claude: 0,
  });
});

it("uses last activity for the rolling session list and UTC days for the chart", () => {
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
  expect(result.rows.map(({ session }) => session.id)).toEqual(["codex"]);
  expect(result.chartMessages).toBe(0);
});

it("preserves the entire selected year when grouping the chart into weeks", () => {
  const result = summarizeTraces([codex], 365, "all", "", now);
  expect(result.periods).toHaveLength(53);
  expect(result.periods[0].from).toBe(336);
  expect(result.periods.at(-1)?.to).toBe(700);
  expect(result.periods.reduce((sum, period) => sum + period.codex, 0)).toBe(9);
});
