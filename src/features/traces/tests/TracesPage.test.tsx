// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { TracesPage } from "../TracesPage";
import { readTrace, readTraces, type Session } from "../api";
import { localDay } from "../model";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../../hooks/useAgentSidebar";
import { agentContextText } from "../../../lib/agentSidebarContext";

vi.mock("../api", () => ({
  getCachedTraces: () => undefined,
  readTrace: vi.fn(),
  readTraces: vi.fn(),
}));

function TracesWorkbench() {
  const sidebar = useAgentSidebarController();
  const { key } = useLocation();
  const [captured, setCaptured] = useState("");
  return (
    <AgentSidebarContext.Provider value={sidebar}>
      <TracesPage />
      <button
        type="button"
        onClick={() =>
          setCaptured(
            agentContextText(sidebar.readContext(key)?.sections ?? []),
          )
        }
      >
        Capture context
      </button>
      <output aria-label="Captured context">{captured}</output>
    </AgentSidebarContext.Provider>
  );
}

it("sorts all sessions by in-range tokens before pagination and restores recency", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  const root = createRoot(container);
  const now = Date.now();
  const day = localDay(now);
  const sessions = Array.from({ length: 22 }, (_, i): Session => ({
    id: String(i),
    title: "Session " + i,
    agent: "codex",
    folder: null,
    branch: null,
    model: null,
    updated_at: now - i,
    activity: [
      [day, { tokens: i === 0 ? 5 : i, messages: 1, tools: 0, errors: 0 }],
      [
        day - 45,
        { tokens: i === 1 ? 100 : 0, messages: 1, tools: 0, errors: 0 },
      ],
    ],
  }));
  vi.mocked(readTraces).mockReturnValue({
    result: Promise.resolve({ sessions, skipped: 0, has_history: true }),
    unsubscribe: vi.fn(),
  });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesPage />
        </MemoryRouter>,
      ),
    );
    const first = () => container.querySelector("tbody button")?.textContent;
    const sort = container.querySelector<HTMLButtonElement>(
      "th[aria-sort] button",
    )!;
    expect(sort.textContent).toBe("Tokens");
    expect(first()).toBe("Session 0");
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!
        .click(),
    );
    expect(first()).toBe("Session 20");
    for (const [direction, title] of [
      ["descending", "Session 21"],
      ["ascending", "Session 1"],
      ["none", "Session 0"],
    ]) {
      await act(async () => sort.click());
      expect(sort.closest("th")?.getAttribute("aria-sort")).toBe(direction);
      expect(first()).toBe(title);
    }
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows daily totals for seven days and weekly totals for longer ranges", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const now = vi
    .spyOn(Date, "now")
    .mockReturnValue(new Date(2026, 11, 9, 12).getTime());
  await i18nReady;
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const fixture = (
    agent: Session["agent"],
    entries: [number, number][],
  ): Session => ({
    id: agent,
    title: agent,
    agent,
    folder: null,
    branch: null,
    model: null,
    updated_at: Date.now(),
    activity: entries.map(([date, tokens]) => [
      localDay(new Date(2026, 11, date, 12).getTime()),
      { tokens, messages: 1, tools: 0, errors: 0 },
    ]),
  });
  vi.mocked(readTraces).mockReturnValue({
    result: Promise.resolve({
      sessions: [
        fixture("codex", [
          [9, 1_230_000_000],
          [7, 240_000_000],
          [6, 600],
        ]),
        fixture("claude", [
          [9, 110_000_000],
          [6, 55],
        ]),
      ],
      skipped: 0,
      has_history: true,
    }),
    unsubscribe: vi.fn(),
  });
  const chart = () =>
    container.querySelector('section[aria-label^="Token usage per"]')!;
  const rows = () => [...chart().querySelectorAll("ol li")].reverse();
  const range = (label: string) =>
    [
      ...container.querySelectorAll<HTMLButtonElement>(
        '[aria-label="Date range"] button',
      ),
    ].find((button) => button.textContent === label)!;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesPage />
        </MemoryRouter>,
      ),
    );

    expect(chart().getAttribute("aria-label")).toBe("Token usage per week");
    expect(rows()).toHaveLength(5);
    expect(rows()[0].textContent).toContain("Dec 7");
    expect(rows()[0].textContent).toContain("1.58B");
    expect(rows()[1].textContent).toContain("655");
    expect(rows()[4].textContent).toContain("Nov 10");

    await act(async () => range("7 days").click());
    expect(chart().getAttribute("aria-label")).toBe("Token usage per day");
    expect(rows()).toHaveLength(7);
    expect(rows()[0].textContent).toContain("Dec 9");
    expect(rows()[0].textContent).toContain("1.34B");
    expect(rows()[1].textContent).toContain("Dec 8");
    expect(rows()[1].querySelector("span[title]")).toBeNull();
    expect(rows()[2].textContent).toContain("240M");

    for (const [label, count] of [
      ["90 days", 14],
      ["1 year", 53],
    ] as const) {
      await act(async () => range(label).click());
      expect(chart().getAttribute("aria-label")).toBe("Token usage per week");
      expect(rows()).toHaveLength(count);
      expect(rows()[0].textContent).toContain("1.58B");
    }

    const [all, codex] = container.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Filter by Agent"] button',
    );
    await act(async () => codex.click());
    expect(rows()[0].textContent).toContain("1.47B");
    expect(chart().textContent).not.toContain("Claude Code");
    await act(async () => {
      all.click();
      range("30 days").click();
    });
    expect(rows()[0].textContent).toContain("1.58B");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    now.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("shows the selected session beside its list, filters its events, and restores row focus", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const now = Date.now();
  const updated = new Date(now);
  updated.setDate(updated.getDate() - 1);
  updated.setHours(14, 19, 37, 0);
  const session: Session = {
    id: "fixture",
    title: "Review activity chart",
    agent: "codex",
    branch: "main",
    model: "gpt-example",
    provider: "openai",
    effort: "medium",
    token_usage: { input: 2_234_500, output: 67, cached_input: 800_100 },
    daily_token_usage: [
      [
        localDay(updated.getTime()),
        { input: 1_234_500, output: 67, cached_input: 617_250 },
      ],
    ],
    folder: "~/demo",
    updated_at: updated.getTime(),
    activity: [
      [
        localDay(updated.getTime()) - 31,
        { messages: 1, tools: 2, tokens: 1_000_000, errors: 1 },
      ],
      [
        localDay(updated.getTime()),
        { messages: 22_400, tools: 12_000, tokens: 1_234_567, errors: 1 },
      ],
    ],
  };
  vi.mocked(readTraces).mockReturnValue({
    result: Promise.resolve({
      sessions: [
        session,
        {
          ...session,
          id: "prompt-only",
          title: "Prompt submitted without a reply",
          model: null,
          effort: null,
          token_usage: null,
          daily_token_usage: undefined,
          updated_at: session.updated_at - 1,
          activity: [
            [
              localDay(session.updated_at),
              { messages: 1, tools: 0, tokens: 0, errors: 0 },
            ],
          ],
        },
      ],
      skipped: 3,
      has_history: true,
    }),
    unsubscribe: vi.fn(),
  });
  vi.mocked(readTrace).mockResolvedValue({
    events: [
      {
        at: now,
        kind: "user",
        tool: null,
        text: "Review this chart",
        has_image: true,
      },
      {
        at: now,
        kind: "tool",
        tool: "Read",
        text: "Read chart data",
        has_image: false,
      },
    ],
    skipped: 0,
    omitted: 0,
  });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesWorkbench />
        </MemoryRouter>,
      ),
    );
    const capture = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Capture context",
    )!;
    const captured = container.querySelector(
      'output[aria-label="Captured context"]',
    )!;
    await act(async () => capture.click());
    expect(captured.textContent).toContain("Token usage: 1.23M");
    expect(captured.textContent).toContain("Some history could not be read");
    expect(captured.textContent).not.toContain("Review activity chart");
    const sessions = container.querySelector(
      'section[aria-label="Sessions"] tbody',
    )!;
    const row = sessions.querySelector("tr")!;
    expect(sessions.textContent).toContain("Prompt submitted without a reply");
    const time = row.querySelector("time")!;
    expect(time.textContent).toBe("14:19:37");
    expect(time.dateTime).toBe(updated.toISOString());
    expect(time.title).toContain("14:19:37");
    expect(row.textContent).toContain("OpenAI");
    expect(row.textContent).toContain("gpt-example · Medium");
    expect(row.querySelector('td[title="22,400"]')?.textContent).toBe("22.4K");
    expect(row.querySelector('td[title="12,000"]')?.textContent).toBe("12K");
    expect(
      container.querySelector(
        'header button[aria-label="History read status"]',
      ),
    ).not.toBeNull();
    expect(container.querySelector("main")?.textContent).not.toContain(
      "Some history could not be read",
    );
    const headings = [...row.closest("table")!.querySelectorAll("th")];
    const tokensColumn = headings.findIndex(
      (heading) => heading.textContent === "Tokens",
    );
    expect(headings[tokensColumn + 1].textContent).toBe("Token cache hit rate");
    expect(row.cells[tokensColumn].textContent).toBe("1.23M");
    expect(row.cells[tokensColumn].title).toBe("1.23M");
    expect(row.cells[tokensColumn + 1].textContent).toBe("50%");
    expect(
      (row.nextElementSibling as HTMLTableRowElement).cells[tokensColumn + 1]
        .textContent,
    ).toBe("—");
    expect(container.textContent).toContain("1 tool result marked failed");
    const rowButton = row.querySelector<HTMLButtonElement>("button")!;
    await act(async () => rowButton.click());
    const panel = container.querySelector("aside")!;
    expect(rowButton.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("dialog")).toBeNull();
    expect(panel.textContent).toContain("Review this chart");
    expect(panel.textContent).toContain("Image attachment");
    expect(panel.textContent).toContain("gpt-example · Medium");
    expect(panel.textContent).toContain("Input tokens1.23M");
    expect(panel.textContent).toContain("Output tokens67");
    expect(panel.textContent).toContain("Cached input tokens617K");
    await act(async () => capture.click());
    expect(captured.textContent).toContain("Review activity chart");
    expect(captured.textContent).toContain("Model: gpt-example · Medium");
    expect(captured.textContent).not.toContain("Review this chart");

    const tools = [...panel.querySelectorAll("button")].find(
      (button) => button.textContent === "Tools",
    )!;
    await act(async () => tools.click());
    expect(panel.textContent).not.toContain("Review this chart");
    const tool = panel.querySelector("details")!;
    expect(tool.open).toBe(false);
    expect(tool.textContent).toContain("Read chart data");

    const close = panel.querySelector<HTMLButtonElement>(
      'button[aria-label="Close"]',
    )!;
    await act(async () => close.click());
    expect(container.querySelector("aside")).toBeNull();
    expect(document.activeElement).toBe(rowButton);

    expect(container.querySelector("h1")?.textContent).toBe("Usage statistics");
    const metricGroup = container.querySelector('[aria-label="Trend metric"]')!;
    const [tokenMetric, , messagesMetric] = [
      ...metricGroup.querySelectorAll("button"),
    ];
    expect(tokenMetric.textContent).toContain("Token usage");
    expect(tokenMetric.getAttribute("aria-pressed")).toBe("true");
    expect(
      container.querySelector('section[aria-label="Token usage per week"]'),
    ).not.toBeNull();
    await act(async () => messagesMetric.click());
    expect(messagesMetric.getAttribute("aria-pressed")).toBe("true");
    expect(
      container.querySelector('section[aria-label="Messages per day"]'),
    ).not.toBeNull();
    await act(async () => tokenMetric.click());
    expect(tokenMetric.getAttribute("aria-pressed")).toBe("true");
    const tokenChart = container.querySelector(
      'section[aria-label="Token usage per week"]',
    )!;
    expect(
      tokenChart.querySelector('li span[title="1,234,567"]')?.textContent,
    ).toBe("1.23M");
    expect(tokenChart.textContent).not.toContain("Claude Code");
    const projectPie = container.querySelector(
      "section[aria-labelledby]:has(ul)",
    )!;
    expect(projectPie.querySelector("h2")?.textContent).toBe("Project usage");
    expect(projectPie.querySelector('[title="~/demo"]')?.textContent).toBe(
      "~/demo",
    );
    expect(projectPie.querySelector('[title="1,234,567"]')?.textContent).toBe(
      "1.23M Tokens100%",
    );
    const tokenDetails = container.querySelector(
      'dl[aria-label="Recorded token details"]',
    );
    expect(
      [...tokenDetails!.querySelectorAll("dd")].map((item) => item.textContent),
    ).toEqual(["1.23M", "67", "617K", "50%"]);

    const tabs = [
      ...container.querySelectorAll<HTMLButtonElement>(
        '[role="tablist"] [role="tab"]',
      ),
    ];
    expect(tabs).toHaveLength(4);
    await act(async () =>
      tabs[0].dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      ),
    );
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);
    const providers = container.querySelector(
      'section[aria-label="Providers"]',
    )!;
    expect(providers.querySelector("tbody")?.textContent).toContain("OpenAI");
    expect(providers.querySelector("tbody")?.textContent).not.toContain(
      "gpt-example",
    );
    expect(
      providers.querySelector('tbody td[title="1.23M"]')?.textContent,
    ).toBe("1.23M");

    await act(async () => tabs[2].click());
    const models = container.querySelector('section[aria-label="Models"]')!;
    expect(models.textContent).toContain("1 session has no model");
    expect(models.querySelector('[role="group"]')?.textContent).not.toContain(
      "Unrecorded model",
    );
    const effortRows = Array.from(
      models.querySelectorAll(
        '[aria-label="Reasoning effort breakdown"] tbody tr',
      ),
    );
    expect(
      effortRows.map((row) => row.querySelector("th")?.textContent),
    ).toEqual(["Medium"]);
    expect(models.querySelector('[role="group"]')?.textContent).toContain(
      "GPT",
    );
    expect(
      models.querySelector('[aria-label="Reasoning effort breakdown"]')
        ?.textContent,
    ).toContain("Medium");
    expect(
      models.querySelector('[aria-label="Model breakdown"]')?.textContent,
    ).toContain("gpt-example · Medium");

    await act(async () => tabs[3].click());
    const overview = container.querySelector(".trace-usage-overview")!;
    const tabList = tabs[3].closest('[role="tablist"]')!;
    const diagnosticsPanel = container.querySelector(
      '[role="tabpanel"]:not([hidden])',
    )!;
    expect(
      overview.querySelector('section[aria-label="Token usage per week"]'),
    ).toBe(tokenChart);
    expect(overview.querySelector("section[aria-labelledby]:has(ul)")).toBe(
      projectPie,
    );
    expect(overview.compareDocumentPosition(tabList)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(tabList.compareDocumentPosition(diagnosticsPanel)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(
      container.querySelector('section[aria-label="Top 5 models by tokens"]')
        ?.textContent,
    ).toContain("gpt-example1.23M");
    const summary = container.querySelector(
      'section[aria-label="Usage diagnostics"]',
    )!;
    expect(
      summary.querySelector('[aria-label="Usage checks"]')?.textContent,
    ).toContain("Input cache");
    const effort = [...summary.querySelectorAll("article")].find(
      (article) =>
        article.querySelector("h3")?.textContent ===
        "Reasoning effort breakdown",
    )!;
    expect(
      [...effort.querySelectorAll("dt")].map((item) => item.textContent),
    ).toEqual(["Default effort", "Medium"]);
    expect(effort.textContent).toContain("1 session");
    expect(effort.textContent).toContain("50%");
    expect(effort.textContent).toContain("617K Tokens");
    expect(
      summary.querySelector("section[aria-labelledby]:has(ul)"),
    ).toBeNull();
    expect(
      container.querySelectorAll('dl[aria-label="Recorded token details"] dd'),
    ).toHaveLength(2);
    await act(async () => tabs[0].click());
    expect(
      overview.querySelector('section[aria-label="Token usage per week"]'),
    ).toBe(tokenChart);
    await act(async () => tabs[3].click());
    const currentSummary = container.querySelector(
      'section[aria-label="Usage diagnostics"]',
    )!;
    expect(
      currentSummary.querySelector('[title="Token cache hit rate"]')
        ?.textContent,
    ).toBe("50%");
    expect(
      currentSummary.querySelector('dl dd[title="617,250"]')?.textContent,
    ).toBe("617K Tokens");
    const highSession = currentSummary.querySelector<HTMLButtonElement>(
      'section[aria-label="Highest-token sessions"] ol li button',
    )!;
    expect(highSession.querySelector('[title="1,234,567"]')?.textContent).toBe(
      "1.23M Tokens",
    );
    await act(async () => highSession.click());
    expect(container.querySelector("aside")?.textContent).toContain(
      "Review this chart",
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("combines worktree usage, shows the top three nonzero projects, and scopes project diagnostics", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const now = Date.now();
  const day = localDay(now);
  const sample = (
    title: string,
    folder: string | null,
    tokens: number,
    overrides: Partial<Session> = {},
  ): Session => ({
    id: title,
    title,
    agent: "codex",
    folder,
    branch: null,
    model: "gpt-example",
    updated_at: now,
    activity: [[day, { tokens, messages: 1, tools: 0, errors: 0 }]],
    ...overrides,
  });
  vi.mocked(readTraces).mockReturnValue({
    result: Promise.resolve({
      sessions: [
        sample("Largest session", "~/one/demo", 975, {
          activity: [
            [day - 45, { tokens: 10_000, messages: 1, tools: 0, errors: 0 }],
            [day, { tokens: 975, messages: 1, tools: 0, errors: 0 }],
          ],
        }),
        sample("Other Agent", "~/worktrees/demo-feature", 200, {
          agent: "claude",
          project_folder: "~/one/demo",
          token_usage: { input: 190, output: 10, cached_input: null },
        }),
        sample("Retry sample", "~/two/demo", 300, {
          effort: "default",
          provider: "custom",
          activity: [[day, { tokens: 300, messages: 1, tools: 6, errors: 4 }]],
          token_usage: { input: 280, output: 20, cached_input: 10 },
        }),
        sample("No tool calls", "~/two/demo", 0, { effort: "none" }),
        sample("Without folder", null, 100),
        sample("At threshold", "~/boundary", 16),
        sample("Below threshold", "~/small", 9),
      ],
      skipped: 0,
      has_history: true,
    }),
    unsubscribe: vi.fn(),
  });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesPage />
        </MemoryRouter>,
      ),
    );
    const cacheHitRate = () =>
      [
        ...container.querySelectorAll(
          'dl[aria-label="Recorded token details"] dt',
        ),
      ].find((item) => item.textContent === "Token cache hit rate")
        ?.nextElementSibling?.textContent;
    expect(cacheHitRate()).toBe("3.6%");
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    await act(async () => tabs[3].click());
    const chart = container.querySelector("section[aria-labelledby]:has(ul)")!;
    expect(chart.querySelector("h2")?.textContent).toBe("Project usage");
    const projectRows = () =>
      chart.querySelectorAll<HTMLButtonElement>("li button");
    expect(projectRows()).toHaveLength(3);
    const [first, second, unknown] = projectRows();
    expect(first.textContent).toContain("~/one/demo");
    expect(first.querySelector('[title="1,175"]')).not.toBeNull();
    expect(first.textContent).toContain("73.4%");
    expect(second.textContent).toContain("~/two/demo");
    expect(unknown.textContent).toContain("Unrecorded directory");
    expect(unknown.querySelector('[title="100"]')).not.toBeNull();
    expect(chart.textContent).not.toContain("~/worktrees/demo-feature");
    expect(chart.textContent).not.toContain("~/boundary");
    expect(chart.textContent).not.toContain("~/small");
    const disclosure = chart.querySelector<HTMLButtonElement>(
      'button[aria-expanded="false"]',
    )!;
    expect(disclosure.textContent).toBe("Show 2 more projects");
    await act(async () => disclosure.click());
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    expect(projectRows()).toHaveLength(5);
    expect(chart.textContent).toContain("~/boundary");
    expect(chart.textContent).toContain("~/small");
    await act(async () => disclosure.click());
    expect(chart.textContent).not.toContain("~/small");
    const ranking = () =>
      container.querySelector('section[aria-label="Highest-token sessions"]')!
        .textContent;
    expect(ranking()).toContain("Largest session");
    await act(async () => first.click());
    expect(ranking()).toContain("Largest session");
    expect(ranking()).toContain("Other Agent");
    expect(ranking()).not.toContain("Retry sample");

    await act(async () => second.click());
    expect(second.getAttribute("aria-pressed")).toBe("true");
    expect(ranking()).toContain("Retry sample");
    expect(ranking()).not.toContain("Largest session");
    const diagnostics = container.querySelector('[aria-label="Usage checks"]')!;
    expect(diagnostics.textContent).toContain("270 uncached input tokens");
    expect(diagnostics.textContent).toContain("1 / 1 sessions that used tools");
    expect(diagnostics.textContent).toContain("4 failed tool results");
    const effort = [...diagnostics.querySelectorAll("article")].find(
      (article) =>
        article.querySelector("h3")?.textContent ===
        "Reasoning effort breakdown",
    )!;
    expect(
      [...effort.querySelectorAll("dt")].map((item) => item.textContent),
    ).toEqual(["Default effort", "None"]);
    const [recorded, missing] = effort.querySelectorAll("dd");
    expect(recorded.textContent).toContain("50%1 session");
    expect(recorded.textContent).toContain("270 Tokens");
    expect(missing.textContent).toBe("50%1 session");

    const metrics = chart.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Project comparison metric"] button',
    );
    await act(async () => first.click());
    await act(async () => metrics[1].click());
    expect(projectRows()).toHaveLength(1);
    expect(chart.querySelector("li")?.textContent).toContain("~/two/demo");
    expect(chart.querySelector('li [title="270"]')?.textContent).toContain(
      "100%",
    );
    expect(ranking()).toContain("Largest session");
    await act(async () => second.click());
    await act(async () => metrics[2].click());
    expect(projectRows()).toHaveLength(1);
    expect(chart.querySelector('li [title="4"]')?.textContent).toContain(
      "4 failures",
    );
    expect(ranking()).not.toContain("Largest session");

    await act(async () => second.click());
    expect(second.getAttribute("aria-pressed")).toBe("false");
    expect(ranking()).toContain("Largest session");

    await act(async () => tabs[2].click());
    const modelDetails = container.querySelector(
      '[aria-label="Model breakdown"] tbody',
    );
    expect(modelDetails?.textContent).toContain(
      "Provider unrecorded (Claude Code)",
    );
    expect(modelDetails?.textContent).toContain("Provider unrecorded (Codex)");
    expect(modelDetails?.querySelector('[title="custom"]')?.textContent).toBe(
      "Custom provider",
    );
    const efforts = Array.from(
      container.querySelectorAll(
        '[aria-label="Reasoning effort breakdown"] tbody tr',
      ),
    );
    expect(
      efforts.map((row) =>
        [...row.children].slice(0, 3).map((cell) => cell.textContent),
      ),
    ).toEqual([
      ["Default effort", "6", "1,600"],
      ["None", "1", "0"],
    ]);
    const filters = container.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Filter by Agent"] button',
    );
    const claude = [...filters].find(
      (button) => button.textContent === "Claude Code",
    )!;
    await act(async () => claude.click());
    expect(cacheHitRate()).toBe("—");
    await act(async () => filters[0].click());
    expect(cacheHitRate()).toBe("3.6%");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
