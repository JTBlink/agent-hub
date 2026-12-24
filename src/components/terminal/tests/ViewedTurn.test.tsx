// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runHerdrAction } from "@app/herdr";
import { TerminalPane } from "../TerminalPane";
import { RemoteTerminalTab } from "../../../features/herdr/remote/RemoteTerminalTab";
import {
  markRemoteSeen,
  remoteViewer,
} from "../../../features/herdr/remote/api";
import { useHerdrSidebarLists } from "../../../features/herdr/hooks/useHerdrSidebarLists";
import { HerdrSidebarViewTabs } from "../../../features/herdr/components/HerdrSidebarViewTabs";
import type { TerminalEvent } from "../../../lib/terminalApi";
vi.mock("@app/herdr", () => ({ runHerdrAction: vi.fn(), herdrEnabled: true }));

vi.mock("../../../features/herdr/remote/api", async (load) => ({
  ...(await load<typeof import("../../../features/herdr/remote/api")>()),
  remoteViewer: vi.fn(),
  markRemoteSeen: vi.fn(),
}));
vi.mock("../../../lib/tauri", () => ({
  getSettings: vi.fn(async () => null),
  ackTerminal: vi.fn(async () => {}),
  closeTerminal: vi.fn(async () => {}),
  resizeTerminal: vi.fn(async () => {}),
}));
vi.mock("@xterm/xterm", async () => ({
  Terminal: (await import("../../../test/terminalEmulator")).TerminalEmulator,
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit() {}
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
const target = {
  session: "default",
  workspace_id: "hc:space/a",
  pane_id: "hc:t1",
  terminal_id: "hc:id1",
  agent_session: { app: "codex", identity: "id1" },
  revision: 1,
};
const machine = { id: "box", name: "runner", session: null };
const session = {
  id: "pty",
  project_id: "p",
  cwd: "/workspace",
  exited: false,
};
let event: (e: TerminalEvent) => void;
let root: Root;
let host: HTMLElement;
let focused = true;
const output = async () =>
  act(async () => {
    event({ kind: "output", seq: 1, data: btoa("ready") });
    await vi.advanceTimersByTimeAsync(1);
  });
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.mocked(runHerdrAction).mockResolvedValue({ output: null, target: null });
  vi.mocked(markRemoteSeen).mockResolvedValue(undefined);
  vi.mocked(remoteViewer).mockImplementation(
    async (_s, _m, _p, _size, send) => {
      event = send;
      return session;
    },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  await vi.advanceTimersByTimeAsync(10001);
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const create = async (_size: unknown, send: typeof event) => {
  event = send;
  return { ...session, core_terminal: target };
};
const local = (
  revision: number,
  visible = true,
  status = "done",
  terminal_id = target.terminal_id,
) =>
  act(async () =>
    root.render(
      <TerminalPane
        projectId="p"
        active={false}
        visible={visible}
        createSession={create}
        appearance={{ target: { ...target, terminal_id, revision }, status }}
        onReady={() => {}}
      />,
    ),
  );

it("only marks a matching local viewer after output and while visible, once per turn", async () => {
  await local(1);
  expect(runHerdrAction).not.toHaveBeenCalled();
  await local(1, false);
  await output();
  await local(1, true, "done", "hc:different");
  expect(runHerdrAction).not.toHaveBeenCalled();
  await local(1);
  expect(runHerdrAction).toHaveBeenCalledExactlyOnceWith(target, "mark_seen");
  await local(1, true, "idle");
  await local(1);
  expect(runHerdrAction).toHaveBeenCalledTimes(1);
  await local(2);
  expect(runHerdrAction).toHaveBeenLastCalledWith(
    { ...target, revision: 2 },
    "mark_seen",
  );
  await act(async () => event({ kind: "exit", code: 0 }));
  await local(3);
  expect(runHerdrAction).toHaveBeenCalledTimes(2);
});

const remote = (turn: number, status = "done") => {
  const tab = {
    id: "tab",
    name: "",
    layout: null,
    panes: [
      {
        address: "t1",
        identity: "id1",
        name: "",
        cwd: "",
        app: "claude",
        turn,
        status,
      },
    ],
  };
  return act(async () =>
    root.render(
      <RemoteTerminalTab
        target={{ session: "default", machine }}
        space={{ id: "space", name: "", folder: "", tabs: [tab] }}
        tab={tab}
        onSelect={() => {}}
        onControl={() => {}}
        onStop={() => {}}
        onSplit={() => {}}
        disabled={false}
      />,
    ),
  );
};
it("does not clear a remote completion from the background, even on a stale snapshot", async () => {
  focused = false;
  await remote(4);
  await output();
  expect(markRemoteSeen).not.toHaveBeenCalled();
  focused = true;
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(markRemoteSeen).toHaveBeenCalledExactlyOnceWith(
    "default",
    machine,
    { address: "t1", identity: "id1" },
    4,
  );
  await remote(4);
  expect(markRemoteSeen).toHaveBeenCalledOnce();
  await remote(5, "blocked");
  expect(markRemoteSeen).toHaveBeenCalledTimes(2);
  await remote(5);
  expect(markRemoteSeen).toHaveBeenCalledTimes(2);
  expect(remoteViewer).toHaveBeenCalledOnce();
});

it("retries a failed write only while still viewing the same turn", async () => {
  vi.mocked(markRemoteSeen).mockRejectedValueOnce(new Error("offline"));
  await remote(1);
  await output();
  expect(markRemoteSeen).toHaveBeenCalledOnce();
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(markRemoteSeen).toHaveBeenCalledTimes(2);
  vi.mocked(markRemoteSeen).mockRejectedValueOnce(new Error("offline"));
  await remote(2);
  await remote(3);
  await act(async () => vi.advanceTimersByTimeAsync(8000));
  expect(markRemoteSeen).toHaveBeenCalledTimes(4);
});

it("waits for viewport visibility and respects another client's unread mark until the next visit", async () => {
  let show!: (visible: boolean) => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(update: IntersectionObserverCallback) {
        show = (visible) =>
          update(
            [
              {
                isIntersecting: visible,
                intersectionRect: { width: 300, height: 200 },
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {}
      disconnect() {}
    },
  );
  await remote(8);
  await output();
  await act(async () => show(false));
  expect(markRemoteSeen).not.toHaveBeenCalled();
  await act(async () => show(true));
  await remote(8, "idle");
  await remote(8);
  expect(markRemoteSeen).toHaveBeenCalledOnce();
  await act(async () => show(false));
  await act(async () => show(true));
  expect(markRemoteSeen).toHaveBeenCalledTimes(2);
});

it("ignores a viewer that fails while its first output is still being parsed", async () => {
  await remote(9);
  await act(async () => {
    event({ kind: "output", seq: 1, data: btoa("attach failed") });
    event({ kind: "exit", code: 1 });
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(markRemoteSeen).not.toHaveBeenCalled();
});

it("keeps reminders for other addresses and new turns and restores a failed write", async () => {
  let fail!: () => void;
  vi.mocked(runHerdrAction).mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error("offline"));
      }),
  );
  function Reminders({ revision }: { revision: number }) {
    const agents = [target.pane_id, "hc:t2"].map((pane_id) => ({
      ...target,
      pane_id,
      revision,
      tab_id: "tab",
      focused: true,
      cwd: null,
      name: null,
      agent: "codex",
      agent_status: "done",
    }));
    const { viewTabs } = useHerdrSidebarLists(
      "default",
      {
        version: "herdr-core",
        workspaces: [],
        tabs: [],
        panes: agents,
        agents,
      },
      false,
      true,
    );
    return <HerdrSidebarViewTabs {...viewTabs} />;
  }
  const render = (revision: number) =>
    act(async () =>
      root.render(
        <>
          <Reminders revision={revision} />
          <TerminalPane
            projectId="p"
            active
            createSession={create}
            appearance={{ target, status: "done" }}
            onReady={() => {}}
          />
        </>,
      ),
    );
  const count = () =>
    host.querySelector('[data-agent-reminder="completed"]')?.textContent;
  await render(1);
  expect(count()).toBe("2");
  await output();
  expect(count()).toBe("1");
  await render(2);
  expect(count()).toBe("2");
  await render(1);
  expect(count()).toBe("1");
  await act(async () => fail());
  expect(count()).toBe("2");
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(count()).toBe("1");
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(count()).toBe("2");
});

it("does not revive a failed viewer on a late creation reply", async () => {
  vi.mocked(remoteViewer).mockImplementationOnce(
    async (_s, _m, _p, _size, send) => {
      send({ kind: "output", seq: 1, data: btoa("connection lost") });
      send({ kind: "error", message: "lost" });
      return session;
    },
  );
  await remote(2);
  await act(async () => vi.advanceTimersByTimeAsync(100));
  expect(markRemoteSeen).not.toHaveBeenCalled();
});
