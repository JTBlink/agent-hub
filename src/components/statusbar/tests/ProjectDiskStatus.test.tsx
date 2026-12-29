// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProjectDiskStatus } from "../ProjectDiskStatus";
import { getProjectDiskUsage } from "../../../lib/worktreeApi";

let projectId = "initial";
vi.mock("../../../hooks/useWorkspaceFiles", () => ({
  useWorkspaceFiles: () => ({ checkout: { projectId } }),
}));
vi.mock("../../../lib/worktreeApi", () => ({ getProjectDiskUsage: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("skips brief visits, isolates projects and scans again only on click", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const host = document.createElement("div");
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
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(1024 ** 3)
    .mockResolvedValueOnce(2 * 1024 ** 3);
  try {
    await visit("initial");
    await visit("a");
    await tick();
    expect(getProjectDiskUsage).toHaveBeenCalledExactlyOnceWith("a");
    await visit("b");
    await tick();
    await act(async () => finish(1024 ** 2));
    expect(host.textContent).toBe("1.0 GiB");
    await visit("a");
    await tick();
    expect(host.textContent).toBe("1.0 MiB");
    expect(getProjectDiskUsage).toHaveBeenCalledTimes(2);
    const button = host.querySelector("button")!;
    await act(async () => button.click());
    expect(button.disabled).toBe(true);
    expect(host.textContent).toBe("1.0 MiB");
    await tick();
    expect(host.textContent).toBe("2.0 GiB");
    expect(getProjectDiskUsage).toHaveBeenCalledTimes(3);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
