import { expect, it } from "vitest";
import type { Session } from "./api";
import { analyzeUsage } from "./usageModel";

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
