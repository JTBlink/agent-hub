// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProjectDiskStatus } from "../ProjectDiskStatus";
import { getProjectDiskUsage } from "../../../lib/worktreeApi";

const usage = (total: number) => ({
  total,
  largest: [{ path: "/repo/target", bytes: total / 2 }],
});

let projectId = "initial";
let worktreePath = "/local";
vi.mock("../../../hooks/useWorkspaceFiles", () => ({
  useWorkspaceFiles: () => ({ checkout: { projectId, worktreePath } }),
}));
vi.mock("../../../hooks/useProjectWorktrees", () => ({
  cachedProjectWorktrees: (id: string) =>
    id === "mixed" ? [{ path: "/Volumes/Drive/other" }] : [],
}));
vi.mock("../../../lib/worktreeApi", () => ({ getProjectDiskUsage: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("skips brief visits, ignores stale results and refreshes on return and click", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const visit = async (id: string) => {
    projectId = id;
    await act(async () => root.render(<ProjectDiskStatus />));
  };
  const tick = async () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
  let finish!: (n: number) => void;
  vi.mocked(getProjectDiskUsage)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = (bytes) => resolve(usage(bytes));
        }),
    )
    .mockResolvedValueOnce(usage(1024 ** 3))
    .mockResolvedValueOnce(usage(3 * 1024 ** 2))
    .mockResolvedValueOnce({ total: 2 * 1024 ** 3, largest: [] });
  try {
    await visit("initial");
    await visit("a");
    await tick();
    expect(getProjectDiskUsage).toHaveBeenCalledExactlyOnceWith("a");
    await visit("brief");
    await visit("a");
    await tick();
    expect(getProjectDiskUsage).toHaveBeenCalledExactlyOnceWith("a");
    await visit("b");
    await tick();
    await act(async () => finish(1024 ** 2));
    expect(host.textContent).toBe("1.0 GiB");
    await visit("a");
    await tick();
    expect(host.textContent).toBe("3.0 MiB");
    expect(getProjectDiskUsage).toHaveBeenCalledTimes(3);
    const button = host.querySelector("button")!;
    await act(async () => button.click());
    const panel = document.querySelector('[role="dialog"]')!;
    expect(panel.textContent).toContain("repo/target");
    expect(panel.textContent).toContain("1.5 MiB");
    expect(panel.textContent).toContain("50.0%");
    await tick();
    expect(getProjectDiskUsage).toHaveBeenCalledTimes(3);
    const refresh = panel.querySelector("button")!;
    refresh.focus();
    await act(async () => refresh.click());
    expect(document.activeElement).toBe(panel);
    expect(refresh.disabled).toBe(true);
    expect(host.textContent).toBe("3.0 MiB");
    await tick();
    expect(host.textContent).toBe("2.0 GiB");
    expect(getProjectDiskUsage).toHaveBeenCalledTimes(4);
    expect(panel.textContent).toContain("systemLoad.projectDisk.empty");
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(button);
    await act(async () => button.click());
    await act(async () => {
      document.body.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true }),
      );
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it.each([
  ["external", "/Volumes/External/project"],
  ["mixed", "/local/main"],
])(
  "protects %s on startup and scans once when switching back",
  async (id, startPath) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    const host = document.createElement("div");
    const root = createRoot(host);
    const scan = vi
      .mocked(getProjectDiskUsage)
      .mockClear()
      .mockResolvedValue(usage(1024 ** 3));
    const visit = async (path: string) => {
      projectId = id;
      worktreePath = path;
      await act(async () => root.render(<ProjectDiskStatus />));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60000);
      });
    };
    try {
      await visit(startPath);
      expect(scan).not.toHaveBeenCalled();
      const button = host.querySelector("button")!;
      expect(button.textContent).toBe("systemLoad.projectDisk.measure");
      await act(async () => button.click());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(button.textContent).toBe("1.0 GiB");
      await visit("/local/checkout");
      await visit("/Volumes/External/project");
      expect(host.textContent).toBe("1.0 GiB");
      expect(scan).toHaveBeenCalledExactlyOnceWith(id);
      projectId = "other";
      await act(async () => root.render(<ProjectDiskStatus />));
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      scan.mockClear();
      await visit(startPath);
      await visit("/local/another");
      expect(scan).toHaveBeenCalledExactlyOnceWith(id);
      expect(host.textContent).toBe("1.0 GiB");
    } finally {
      worktreePath = "/local";
      await act(async () => root.unmount());
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  },
);

it("retries failed scans from the panel", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  projectId = "retry";
  worktreePath = "/Volumes/External/retry";
  const host = document.createElement("div");
  const root = createRoot(host);
  vi.mocked(getProjectDiskUsage)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(usage(4096));
  try {
    await act(async () => root.render(<ProjectDiskStatus />));
    await act(async () => host.querySelector("button")!.click());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    const panel = document.querySelector('[role="dialog"]')!;
    expect(panel.textContent).toContain("systemLoad.projectDisk.failed");
    await act(async () => panel.querySelector("button")!.click());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(panel.textContent).toContain("50.0%");
    expect(host.textContent).toBe("4 KiB");
  } finally {
    worktreePath = "/local";
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
