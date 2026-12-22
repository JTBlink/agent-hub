import { expect, it } from "vitest";
import type { Session } from "../api";
import { analyzeUsage } from "../usageModel";

it("groups usage by provider and reported model effort using only known splits and cache input", () => {
  const base: Session = {
    id: "first",
    agent: "codex",
    model: "demo",
    effort: "high",
    provider: "openai",
    title: null,
    branch: null,
    folder: null,
    updated_at: 0,
    activity: [],
    token_usage: { input: 100, output: 20, cached_input: 50 },
  };
  const row = (session: Session, tokens: number) => ({
    session,
    usage: session.token_usage ?? null,
    activeDays: 1,
    counts: { messages: 0, errors: 0, tools: 0, tokens },
  });
  const result = analyzeUsage([
    row(base, 120),
    row(
      {
        ...base,
        id: "second",
        effort: "medium",
        token_usage: { input: 40, output: 10, cached_input: null },
      },
      50,
    ),
    row(
      {
        ...base,
        id: "third",
        provider: null,
        model: "other",
        effort: null,
        token_usage: null,
      },
      200,
    ),
  ]);

  expect(result.total).toMatchObject({
    sessions: 3,
    tokens: 370,
    input: 140,
    output: 30,
    splitSessions: 2,
    cacheRead: 50,
    cacheInput: 100,
    cacheSessions: 1,
  });
  expect(result.models.map(({ model }) => model)).toEqual([
    "other",
    "demo · High",
    "demo · Medium",
  ]);
  expect(result.topModels).toEqual([
    { model: "other", tokens: 200 },
    { model: "demo", tokens: 170 },
  ]);
  expect(
    result.providers.map(({ provider, tokens }) => [provider, tokens]),
  ).toEqual([
    [null, 200],
    ["OpenAI", 170],
  ]);
  expect(result.highest.map(({ session }) => session.id)).toEqual([
    "third",
    "first",
    "second",
  ]);

  const labels = analyzeUsage([
    row(base, 120),
    row({ ...base, id: "literal", effort: null, model: "demo · High" }, 50),
  ]);
  expect(labels.models).toHaveLength(2);
  expect(labels.models.map(({ tokens }) => tokens)).toEqual([120, 50]);
});

it("keeps log sources distinct and groups missing effort with Default", () => {
  const session: Session = {
    id: "source",
    model: "claude-example",
    agent: "claude",
    title: null,
    branch: null,
    folder: null,
    updated_at: 0,
    activity: [],
  };
  const sessions: Session[] = [
    session,
    { ...session, id: "default", effort: "default" },
    { ...session, id: "explicit-low", effort: "LOW" },
    { ...session, id: "gateway", provider: "anthropic", effort: "high" },
    { ...session, id: "codex", agent: "codex", effort: " " },
    { ...session, id: "custom", agent: "codex", effort: " vendor-deep " },
  ];
  const result = analyzeUsage(
    sessions.map((item) => ({
      session: item,
      counts: { messages: 0, errors: 0, tools: 0, tokens: 100 },
      usage: null,
      activeDays: 1,
    })),
  );
  expect(result.providers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ logAgent: "claude", sessions: 3, tokens: 300 }),
      expect.objectContaining({ logAgent: "codex", sessions: 2, tokens: 200 }),
      expect.objectContaining({
        provider: "Anthropic",
        sessions: 1,
        tokens: 100,
      }),
    ]),
  );
  expect(result.models).toHaveLength(6);
  expect(
    result.efforts.map(({ effort, sessions, tokens }) => [
      effort,
      sessions,
      tokens,
    ]),
  ).toEqual([
    ["default", 3, 300],
    ["low", 1, 100],
    ["high", 1, 100],
    ["vendor-deep", 1, 100],
  ]);
});

it("recognizes GPT and Claude model families from the model name, not the Agent", () => {
  const session: Session = {
    id: "sample",
    title: null,
    agent: "codex",
    folder: null,
    branch: null,
    model: "openai/gpt-6.2",
    effort: "medium",
    updated_at: 0,
    activity: [],
  };
  const result = analyzeUsage([
    {
      session,
      counts: { tokens: 75, messages: 1, tools: 0, errors: 0 },
      usage: null,
      activeDays: 1,
    },
    {
      session: {
        ...session,
        id: "claude",
        model: "anthropic/Claude-Opus",
        effort: "high",
      },
      counts: { tokens: 25, messages: 1, tools: 0, errors: 0 },
      usage: null,
      activeDays: 1,
    },
  ]);
  expect(result.families.get("gpt")?.tokens).toBe(75);
  expect(result.families.get("claude")?.tokens).toBe(25);
  expect(result.efforts.map(({ effort, tokens }) => [effort, tokens])).toEqual([
    ["medium", 75],
    ["high", 25],
  ]);
});

it("keeps prompt-only sessions in the overview and preserves unattributed Token usage in model totals", () => {
  const session: Session = {
    id: "prompt-only",
    agent: "claude",
    model: null,
    title: null,
    folder: null,
    branch: null,
    updated_at: 0,
    activity: [],
  };
  const result = analyzeUsage([
    {
      session,
      counts: { tokens: 0, messages: 1, tools: 0, errors: 0 },
      usage: null,
      activeDays: 1,
    },
    {
      session: { ...session, id: "unknown-model" },
      counts: { tokens: 80, messages: 1, tools: 0, errors: 0 },
      usage: null,
      activeDays: 1,
    },
    {
      session: {
        ...session,
        id: "known-model",
        model: "claude-example",
        effort: "high",
      },
      counts: { tokens: 120, messages: 1, tools: 0, errors: 0 },
      usage: null,
      activeDays: 1,
    },
  ]);
  expect(result.total).toMatchObject({ sessions: 3, tokens: 200 });
  expect(result.modelTotal).toMatchObject({ sessions: 2, tokens: 200 });
  expect(result.providers[0]).toMatchObject({ sessions: 3, tokens: 200 });
  expect(result.families.get("unknown")).toMatchObject({
    sessions: 1,
    tokens: 80,
  });
  expect(result.models.find(({ model }) => model === null)).toMatchObject({
    sessions: 1,
    tokens: 80,
  });
  expect(
    result.efforts.find(({ effort }) => effort === "default"),
  ).toMatchObject({
    sessions: 1,
    tokens: 80,
  });
});
