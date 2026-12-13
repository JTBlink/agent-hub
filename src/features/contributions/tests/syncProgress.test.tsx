// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import type { TaskProvider } from "../../../lib/taskBrowserApi";
import type { ContributionProgress } from "../api";
import { ContributionSyncStage } from "../ContributionSyncProgress";
import type { Report } from "../report";
import { useContributionReport } from "../useContributionReport";

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: (progress: ContributionProgress) => void;
    constructor(onmessage: (progress: ContributionProgress) => void) {
      this.onmessage = onmessage;
    }
  },
  invoke: vi.fn().mockResolvedValue(null),
}));

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

function Workspace({ provider }: { provider: TaskProvider }) {
  const { busy, sync, report } = useContributionReport(provider);
  return busy ? (
    <ContributionSyncStage platform={provider} request="MR" sync={sync} />
  ) : (
    <p>{report?.provider}</p>
  );
}

it("shows repository progress and ignores events from the previous platform", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const requests: {
    progress: (value: ContributionProgress) => void;
    finish: (report: Report) => void;
  }[] = [];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "contribution_report") return undefined;
    const { progress } = args as {
      progress: { onmessage: (value: ContributionProgress) => void };
    };
    return new Promise((finish) =>
      requests.push({ progress: progress.onmessage, finish }),
    );
  });

  const container = document.createElement("div");
  const root = createRoot(container);
  const stage: Extract<ContributionProgress, { stage: "scanning" }> = {
    stage: "scanning",
    host: "github.example.invalid",
    completed: 2,
    total: 5,
    active: ["demo/reading"],
    finished: [
      {
        name: "demo/first",
        outcome: "synced",
        commits: 3,
        requests: 1,
        failure: null,
      },
      {
        name: "demo/quiet",
        outcome: "idle",
        commits: 0,
        requests: 0,
        failure: null,
      },
    ],
  };
  try {
    await act(async () =>
      root.render(<Workspace key="github" provider="github" />),
    );
    await act(async () => requests[0].progress(stage));
    const meter = container.querySelector('[role="progressbar"]');
    expect(meter?.getAttribute("aria-valuenow")).toBe("2");
    expect(meter?.getAttribute("aria-valuemax")).toBe("5");
    expect(container.textContent).toContain("2 of 5 repositories processed");
    expect(container.textContent).toContain("demo/reading");
    expect(container.textContent).toContain("demo/first");

    await act(async () =>
      requests[0].progress({
        ...stage,
        completed: 3,
        active: [],
        finished: [
          {
            name: "demo/reading",
            outcome: "failed",
            commits: null,
            requests: null,
            failure: "rate_limit",
          },
        ],
      }),
    );
    const finished = [
      ...container.querySelectorAll(
        '[aria-labelledby="contribution-sync-finished"] li',
      ),
    ].map((row) => row.textContent);
    expect(finished).toHaveLength(3);
    expect(finished[0]).toContain("demo/reading");
    expect(finished[0]).toContain("Platform rate limit reached");
    expect(finished[2]).toContain("demo/first");

    await act(async () =>
      root.render(<Workspace key="gitlab" provider="gitlab" />),
    );
    await act(async () => requests[0].progress({ ...stage, completed: 3 }));
    expect(container.textContent).toContain("Preparing gitlab contributions");
    expect(container.textContent).not.toContain(stage.host);

    await act(async () =>
      requests[1].finish({
        provider: "gitlab",
        anchor: "2026-12-13",
        sources: [],
      }),
    );
    expect(container.textContent).toBe("gitlab");
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
