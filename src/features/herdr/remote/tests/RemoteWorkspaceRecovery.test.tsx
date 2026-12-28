// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Machine } from "../api";
import { remoteScope } from "../navigation";
import { RemoteWorkspaceRecovery } from "../RemoteWorkspaceRecovery";
import { publishRemoteState } from "../remoteState";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("offers an explicit remote choice across home directories and drops stale matches", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const machine: Machine = {
    id: "peer",
    name: "build",
    session: null,
    state: "connected",
    target: "build",
    version: "1",
    why: null,
    keeps_running_after_logout: null,
    temporary: false,
  };
  const target = { machine, session: "default" };
  const scope = remoteScope(target);
  const open = vi.fn();
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <RemoteWorkspaceRecovery
          machines={[machine]}
          session="default"
          path="/home/local/work/demo"
          onOpen={open}
        >
          Retry
        </RemoteWorkspaceRecovery>,
      ),
    );
    expect(host.textContent).toBe("Retry");
    await act(async () =>
      publishRemoteState(scope, {
        value: {
          machine,
          spaces: [
            { id: "other", name: "demo", folder: "/work/other", tabs: [] },
            {
              id: "right",
              name: "Demo",
              folder: "/Users/remote/work/demo",
              tabs: [],
            },
          ],
        },
      }),
    );
    expect(host.querySelectorAll("button")).toHaveLength(1);
    expect(host.textContent).toContain("Demo · build");
    expect(open).not.toHaveBeenCalled();
    await act(async () => host.querySelector("button")!.click());
    expect(open).toHaveBeenCalledWith({ ...target, space: "right" });
    await act(async () => publishRemoteState(scope, { error: "offline" }));
    expect(host.textContent).toBe("Retry");
  } finally {
    await act(async () => root.unmount());
    publishRemoteState(scope, {});
    vi.unstubAllGlobals();
  }
});
