import { expect, it } from "vitest";
import type { Session } from "../api";
import type { TraceRow } from "../model";
import { findUsageEvidence } from "../usageFindings";

it("groups unrecorded effort with Default and keeps the other observed efforts", () => {
  const row = (
    id: string,
    effort: string | null,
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

  const rows = [
    row("high-a", "high", 20),
    row("xhigh", "xhigh", 10),
    row("medium", "medium", 100),
    row("elsewhere", " HIGH ", 0, { folder: "~/another", model: null }),
    row("missing-cache", "high", null),
    row("low", "low", null),
    row("custom", " Custom-Level ", 60, { provider: undefined }),
    row("default", "default", null),
    row("unknown", null, 50, { folder: null }),
  ];
  const result = findUsageEvidence(rows);
  expect(result.uncachedSample?.row.session.id).toBe("elsewhere");
  expect(result.efforts).toEqual([
    { effort: "high", sessions: 3, cacheSessions: 2, uncachedInput: 180 },
    { effort: "default", sessions: 2, cacheSessions: 1, uncachedInput: 50 },
    {
      effort: "custom-level",
      sessions: 1,
      cacheSessions: 1,
      uncachedInput: 40,
    },
    { effort: "low", sessions: 1, cacheSessions: 0, uncachedInput: 0 },
    { effort: "medium", sessions: 1, cacheSessions: 1, uncachedInput: 0 },
    { effort: "xhigh", sessions: 1, cacheSessions: 1, uncachedInput: 90 },
  ]);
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
