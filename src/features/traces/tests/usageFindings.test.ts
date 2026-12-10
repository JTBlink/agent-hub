import { expect, it } from "vitest";
import type { Session } from "../api";
import type { TraceRow } from "../model";
import { findUsageEvidence } from "../usageFindings";

it("compares recorded cache input for the same project, provider and model", () => {
  const row = (
    id: string,
    effort: string,
    cached: number | null,
    overrides: Partial<Session> = {},
  ): TraceRow => ({
    session: {
      id,
      agent: "codex",
      model: "gpt-example",
      provider: "example",
      effort,
      title: null,
      branch: null,
      folder: "~/demo",
      updated_at: 0,
      activity: [],
      ...overrides,
    },
    usage: { input: 100, output: 10, cached_input: cached },
    activeDays: 1,
    counts: { messages: 0, errors: 0, tools: 0, tokens: 110 },
  });

  const comparison = [
    row("high-a", "high", 20),
    row("high-b", "xhigh", 10),
    row("medium-a", "medium", 50),
    row("medium-b", "medium", 40),
    row("elsewhere", "high", 0, { folder: "~/another" }),
    row("unknown", "high", null),
  ];
  const result = findUsageEvidence(comparison);
  expect(result.uncachedSample?.row.session.id).toBe("elsewhere");
  expect(result.comparison).toMatchObject({
    model: "gpt-example",
    folder: "~/demo",
    high: { sessions: 2, input: 170 },
    medium: { sessions: 2, input: 110 },
  });
  expect(result.comparison?.sample?.row.session.id).toBe("high-b");

  expect(
    findUsageEvidence(
      comparison.filter(({ session }) => session.id !== "medium-b"),
    ).comparison,
  ).toBeUndefined();
});

it("points to the recorded tool failures and the sessions with multiple active days", () => {
  const totals = { messages: 3, errors: 2, tools: 7, tokens: 100 };
  const session: Session = {
    id: "continued",
    agent: "claude",
    model: "claude-example",
    title: null,
    branch: null,
    folder: null,
    updated_at: 0,
    activity: [
      [1, totals],
      [3, totals],
      [4, { ...totals, messages: 0, tools: 0, errors: 0, tokens: 0 }],
    ],
  };
  const result = findUsageEvidence([
    { session, counts: totals, usage: null, activeDays: 2 },
    {
      session: { ...session, id: "recent" },
      counts: { ...totals, errors: 0 },
      usage: null,
      activeDays: 1,
    },
  ]);
  expect(result.multiDaySessions).toBe(1);
  expect(result.oldestContextSample?.days).toBe(2);
  expect(result.failedSessions).toBe(1);
  expect(result.failureSample?.session.id).toBe("continued");
});
