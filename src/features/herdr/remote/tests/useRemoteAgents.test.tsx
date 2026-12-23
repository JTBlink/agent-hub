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
import { publishRemoteState } from "../remoteState";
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
let pendingOnly = false;
let host: HTMLElement;
let root: Root;

function List({ routed = null }: { routed?: RemoteLocation | null }) {
  const { list, viewTabs } = useRemoteAgents(
    "default",
    machines,
    routed,
    {
      viewTabs: { id: "tabs", value: "agents", pendingCount: 1, onChange() {} },
      include: (agent) => !pendingOnly || agent.agent_status === "blocked",
      list: {
        agents: [local],
        workspaces: [
          {
            workspace_id: local.workspace_id,
            label: "demo",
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
      <output>{viewTabs.pendingCount}</output>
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
  expect(host.querySelector("h3")!.textContent).toBe("demo3");
  expect(host.querySelector("output")!.textContent).toBe("2");

  pendingOnly = true;
  await act(async () => root.render(<List />));
  expect(rows()).toEqual(["Local task", "Fix login · lab"]);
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

  vi.mocked(markRemoteSeen).mockResolvedValue(undefined);
  vi.mocked(remoteSnapshot).mockResolvedValue(layout(machines[0], "idle"));
  await act(async () => finished.click());
  expect(markRemoteSeen).toHaveBeenCalledWith(
    "default",
    machines[0],
    { address: "p1", identity: "term-1" },
    4,
  );
  expect(remoteSnapshot).toHaveBeenCalledWith("default", machines[0]);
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
