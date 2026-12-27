// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HerdrAgentList } from "../../components/HerdrAgentList";
import type { HerdrPane } from "../../lib/herdrControlApi";
import {
  markRemoteSeen,
  pinRemote,
  remoteSnapshot,
  type Machine,
} from "../api";
import { remoteScope, type RemoteLocation } from "../navigation";
import {
  publishRemoteState,
  reloadRemoteState,
  subscribeRemoteWorkspaceActions,
  useRemoteState,
} from "../remoteState";
import { useRemoteAgents } from "../useRemoteAgents";

vi.mock("../api", () => ({
  markRemoteSeen: vi.fn(),
  pinRemote: vi.fn(),
  remoteSnapshot: vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const machine = (id: string, state = "connected"): Machine => ({
  id,
  name: id,
  session: null,
  state,
  target: id,
  version: "0.1.23",
  why: null,
  keeps_running_after_logout: null,
  temporary: false,
});
const layout = (owner: Machine, status: string) => ({
  machine: owner,
  spaces: [
    {
      id: "sp1",
      name: "demo",
      folder: "/srv/demo",
      tabs: [
        {
          id: "t1",
          name: "",
          layout: null,
          panes: [
            {
              address: "p1",
              identity: "term-1",
              name: "Fix login",
              cwd: "/srv/demo",
              app: "claude-code",
              status,
            },
            {
              address: "p2",
              identity: "term-2",
              name: "zsh",
              cwd: "/srv/demo",
              app: null,
              status: null,
            },
          ],
        },
      ],
    },
  ],
});
const local: HerdrPane = {
  pane_id: "p1",
  workspace_id: "hc:space/local",
  tab_id: "t1",
  terminal_id: "term-1",
  cwd: "/projects/demo",
  focused: false,
  revision: 1,
  agent_status: "idle",
  agent: "codex",
  name: "Local task",
  agent_session: null,
};
const machines = [machine("box"), machine("lab"), machine("down", "offline")];
const openLocal = vi.fn();
const openRemote = vi.fn();
const pinLocal = vi.fn();
const changeView = vi.fn();
let pendingOnly = false;
let showStandalone = false;
let host: HTMLElement;
let root: Root;

function List({ routed = null }: { routed?: RemoteLocation | null }) {
  const { list, viewTabs, hasStandalone } = useRemoteAgents(
    "default",
    [...machines].reverse(),
    routed,
    {
      viewTabs: {
        id: "tabs",
        value: "agents",
        pendingCount: 1,
        onChange: changeView,
      },
      showStandalone,
      include: (agent) => !pendingOnly || agent.agent_status === "blocked",
      list: {
        agents: [local],
        workspaces: [
          {
            workspace_id: local.workspace_id,
            label: "demo",
            directory: null,
            branch: null,
            active_tab_id: "",
          },
        ],
        grouped: false,
        busy: false,
        onToggleGrouping() {},
        open: openLocal,
        setPinned: pinLocal,
      },
    },
    openRemote,
  );
  return (
    <>
      <output
        onClick={() => viewTabs.onChange("agents")}
        data-done={viewTabs.completedCount}
        data-standalone={hasStandalone}
      >
        {viewTabs.pendingCount}
      </output>
      <HerdrAgentList {...list} />
    </>
  );
}
const rows = () =>
  [...host.querySelectorAll<HTMLButtonElement>("[data-herdr-item]")].map(
    (row) => row.title,
  );
const row = (title: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("[data-herdr-item]")].find(
    (item) => item.title === title,
  )!;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  pendingOnly = false;
  showStandalone = false;
  vi.mocked(pinRemote).mockResolvedValue(undefined);
  for (const [item, status] of [
    [machines[0], "working"],
    [machines[1], "blocked"],
    [machines[2], "working"],
  ] as const)
    publishRemoteState(remoteScope({ session: "default", machine: item }), {
      value: layout(item, status),
    });
  vi.mocked(remoteSnapshot).mockResolvedValue(layout(machines[1], "blocked"));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("lists agents of every connected machine next to the local ones", async () => {
  await act(async () => root.render(<List />));
  // Rows keep the space and title; a small tag names the other machine.
  expect(rows()).toEqual(["Local task", "Fix login · box", "Fix login · lab"]);
  expect([...host.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "demo",
    "demo",
    "demo",
  ]);
  expect(row("Fix login · box").textContent).toContain("box");
  expect(row("Fix login · lab").textContent).toContain("lab");
  expect(host.querySelector("output")!.textContent).toBe("2");

  pendingOnly = true;
  await act(async () => root.render(<List />));
  expect(rows()).toEqual(["Local task", "Fix login · lab"]);
});

it("keeps machine blocks and layout order even when space names sort differently", async () => {
  const value = layout(machines[0], "working");
  const first = value.spaces[0];
  first.name = "zulu";
  value.spaces.push({
    ...first,
    id: "sp2",
    name: "alpha",
    tabs: [
      {
        ...first.tabs[0],
        panes: [
          {
            ...first.tabs[0].panes[0],
            address: "p3",
            identity: "term-3",
            name: "Second task",
          },
        ],
      },
    ],
  });
  publishRemoteState(
    remoteScope({ session: "default", machine: machines[0] }),
    { value },
  );
  await act(async () => root.render(<List />));
  expect(rows()).toEqual([
    "Local task",
    "Fix login · box",
    "Second task · box",
    "Fix login · lab",
  ]);
});

it("counts standalone agents only when their workspaces are shown", async () => {
  const value = layout(machines[1], "blocked");
  value.spaces[0].id = "standalone";
  publishRemoteState(
    remoteScope({ session: "default", machine: machines[1] }),
    { value },
  );
  await act(async () => root.render(<List />));
  expect(rows()).toEqual(["Local task", "Fix login · box"]);
  const output = host.querySelector("output")!;
  expect(output.textContent).toBe("1");
  expect(output.dataset.standalone).toBe("true");
  await act(async () => output.click());
  expect(changeView).toHaveBeenCalledWith("agents", {
    pending: 0,
    completed: 0,
  });
  showStandalone = true;
  await act(async () => root.render(<List />));
  expect(rows()).toContain("Fix login · lab");
  expect(output.textContent).toBe("2");
  await act(async () => output.click());
  expect(changeView).toHaveBeenCalledWith("agents", {
    pending: 1,
    completed: 0,
  });
});

it("still offers standalone terminals of a machine that went offline", async () => {
  const value = layout(machines[2], "working");
  value.spaces[0].id = "standalone";
  publishRemoteState(
    remoteScope({ session: "default", machine: machines[2] }),
    { value },
  );
  await act(async () => root.render(<List />));
  expect(host.querySelector("output")!.dataset.standalone).toBe("true");
});

it("shows a remote agent's shared status and the time it has held it", async () => {
  const done = layout(machines[0], "idle");
  Object.assign(done.spaces[0].tabs[0].panes[0], {
    display_status: "done",
    turn: 4,
    status_ms: Date.now() - 5 * 60_000,
  });
  publishRemoteState(
    remoteScope({ session: "default", machine: machines[0] }),
    {
      value: done,
    },
  );
  await act(async () => root.render(<List />));
  const finished = row("Fix login · box");
  expect(finished.querySelector("[role=img]")!.getAttribute("aria-label")).toBe(
    "herdr.states.done",
  );
  expect(finished.textContent).toContain("5");

  await act(async () => finished.click());
  expect(openRemote).toHaveBeenCalledOnce();
  expect(markRemoteSeen).not.toHaveBeenCalled();
  expect(host.querySelector("output")!.dataset.done).toBe("1");
});

it("opens and pins an agent on the machine it runs on", async () => {
  await act(async () => root.render(<List />));
  const localRow = row("Local task");
  const labRow = row("Fix login · lab");
  await act(async () => labRow.click());
  expect(openRemote).toHaveBeenCalledWith({
    session: "default",
    machine: machines[1],
    space: "sp1",
    tab: "t1",
    pane: "p1",
  });
  expect(markRemoteSeen).not.toHaveBeenCalled();
  await act(async () => localRow.click());
  expect(openLocal).toHaveBeenCalledWith(local);

  const pin = labRow.parentElement!.querySelector<HTMLButtonElement>(
    "button:not([data-herdr-item])",
  )!;
  await act(async () => pin.click());
  expect(pinRemote).toHaveBeenCalledWith(
    "default",
    machines[1],
    { address: "p1", identity: "term-1" },
    true,
  );
  expect(pinLocal).not.toHaveBeenCalled();
  expect(remoteSnapshot).toHaveBeenCalledWith("default", machines[1]);
});

it("marks the routed machine's focused agent as selected", async () => {
  await act(async () =>
    root.render(
      <List
        routed={{ session: "default", machine: machines[1], pane: "p1" }}
      />,
    ),
  );
  expect(
    [...host.querySelectorAll("[data-herdr-item][aria-pressed=true]")].map(
      (item) => item.getAttribute("title"),
    ),
  ).toEqual(["Fix login · lab"]);
});

function MachineView({ scope }: { scope: string }) {
  const { value, error } = useRemoteState(scope);
  return <output>{error ?? value?.spaces.length}</output>;
}

it("keeps every mounted machine even when more than twenty are connected", async () => {
  const fleet = Array.from({ length: 21 }, (_, index) =>
    machine(String(index)),
  );
  await act(async () =>
    root.render(fleet.map(({ id }) => <MachineView key={id} scope={id} />)),
  );
  await act(async () => {
    for (const item of fleet)
      publishRemoteState(item.id, { value: layout(item, "blocked") });
  });
  expect(host.textContent).toBe("1".repeat(fleet.length));
});

it.each(["success", "error"])(
  "ignores a late %s after closing a space",
  async (outcome) => {
    const item = machines[0];
    const scope = remoteScope({ session: "default", machine: item });
    await act(async () => root.render(<MachineView scope={scope} />));
    const stale = layout(item, "working");
    if (outcome === "error")
      vi.mocked(remoteSnapshot).mockRejectedValueOnce(new Error());
    else vi.mocked(remoteSnapshot).mockResolvedValueOnce(stale);
    await act(async () => {
      const pending = reloadRemoteState(scope, "default", item);
      publishRemoteState(scope, { value: { machine: item, spaces: [] } });
      await pending;
    });
    expect(host.textContent).toBe("0");
  },
);

it("refreshes through the newly opened route when marking an agent seen finishes", async () => {
  const item = machines[0];
  const scope = remoteScope({ session: "default", machine: item });
  const refresh = vi.fn();
  const unsubscribe = subscribeRemoteWorkspaceActions(scope, refresh);
  try {
    await reloadRemoteState(scope, "default", item);
    expect(refresh).toHaveBeenCalledWith("refresh");
    expect(remoteSnapshot).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});
