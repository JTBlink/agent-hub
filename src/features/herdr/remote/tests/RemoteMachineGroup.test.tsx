// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getSettings, setSettings } from "../../../../lib/settingsApi";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import { forgetMachineSpaceColors } from "../../hooks/useHerdrSpaceColors";
import { manageRemoteSpace, remoteSnapshot, type Machine } from "../api";
import { remoteScope, standaloneSpace } from "../navigation";
import { publishRemoteState } from "../remoteState";
import { RemoteMachineGroup } from "../RemoteMachineGroup";

vi.mock("../../../../lib/settingsApi", () => ({
  getSettings: vi.fn(),
  setSettings: vi.fn(),
}));
vi.mock("../api", () => ({
  manageRemoteSpace: vi.fn(),
  remoteSnapshot: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
const translate = vi.hoisted(() =>
  vi.fn<(key: string, options?: unknown) => string>((key) => key),
);
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translate }),
}));

const machine: Machine = {
  id: "m1",
  name: "box",
  session: null,
  state: "connected",
  target: "box",
  version: "0.1.23",
  why: null,
  keeps_running_after_logout: null,
  temporary: false,
};
const space = (id: string, name: string) => ({
  id,
  name,
  folder: "/srv/demo",
  tabs: [],
});
const onClosed = vi.fn();
const onOpen = vi.fn();
let host: HTMLElement;
let root: Root;
let stored: string | null;

const render = (showStandalone = false) =>
  act(async () =>
    root.render(
      <RemoteMachineGroup
        machine={machine}
        session="default"
        showStandalone={showStandalone}
        active
        folded={false}
        onFold={vi.fn()}
        onOpen={onOpen}
        onClosed={onClosed}
        onCreate={vi.fn()}
      />,
    ),
  );

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  stored = null;
  vi.mocked(getSettings).mockImplementation(async () => stored);
  vi.mocked(setSettings).mockImplementation(async (_key, value) => {
    stored = value;
  });
  vi.mocked(manageRemoteSpace).mockResolvedValue([]);
  vi.mocked(remoteSnapshot).mockResolvedValue({
    machine,
    spaces: [space("sp1", ""), space(standaloneSpace, "")],
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const row = (id: string) =>
  host.querySelector<HTMLButtonElement>(
    `[data-herdr-workspace="hc:space/m1/${id}"]`,
  )!;
const rightClick = (id: string) =>
  act(async () => {
    row(id).dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent === text,
  );
const click = (text: string) => act(async () => button(text)!.click());

it("copies remote workspace details or just the path without opening it", async () => {
  await rightClick("sp1");
  await click("herdr.copySpaceInfo");
  expect(writeText).toHaveBeenCalledWith("box / demo\n/srv/demo");
  await rightClick("sp1");
  await click("common.copyPath");
  expect(writeText).toHaveBeenLastCalledWith("/srv/demo");
  expect(onOpen).not.toHaveBeenCalled();
});

it("renames a remote workspace without turning its automatic name into a fixed one", async () => {
  await rightClick("sp1");
  expect(onOpen).not.toHaveBeenCalled();
  await click("herdr.renameSpace");
  const input = document.querySelector<HTMLInputElement>("input")!;
  expect(input.value).toBe("");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, " API ");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  vi.mocked(remoteSnapshot).mockResolvedValue({
    machine,
    spaces: [space("sp1", "API")],
  });
  await click("common.save");
  expect(manageRemoteSpace).toHaveBeenCalledExactlyOnceWith(
    "default",
    machine,
    { action: "rename", space: "sp1", name: "API" },
  );
  expect(row("sp1").textContent).toContain("API");
});

it("counts distinct terminals across remote tabs and cancels with Escape", async () => {
  const tabs = [
    ["a", "b"],
    ["a", "c"],
  ].map((ids, index) => ({
    id: String(index),
    name: "",
    layout: null,
    panes: ids.map((identity, i) => ({
      address: `${index}-${i}`,
      identity,
      name: "",
      cwd: "",
      app: null,
      status: null,
    })),
  }));
  await act(() =>
    publishRemoteState(remoteScope({ session: "default", machine }), {
      value: { machine, spaces: [{ ...space("sp1", "ai"), tabs }] },
    }),
  );
  await rightClick("sp1");
  await click("herdr.closeSpace");
  expect(translate).toHaveBeenCalledWith("herdr.spaceTabs", { count: 2 });
  expect(translate).toHaveBeenCalledWith("herdr.spaceTerminals", { count: 3 });
  await act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(manageRemoteSpace).not.toHaveBeenCalled();
});

it("closes only after confirmation and keeps a failed close open for retry", async () => {
  await rightClick("sp1");
  await click("herdr.closeSpace");
  expect(manageRemoteSpace).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "herdr.spaceTabs",
  );
  const confirm = () =>
    act(async () =>
      [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[role="alertdialog"] button',
        ),
      ]
        .find((item) => item.textContent === "herdr.closeSpace")!
        .click(),
    );
  vi.mocked(manageRemoteSpace).mockRejectedValueOnce(new Error("offline"));
  await confirm();
  expect(document.querySelector('[role="alert"]')).not.toBeNull();
  expect(onClosed).not.toHaveBeenCalled();
  // The space is gone even though one of its terminals kept running.
  vi.mocked(manageRemoteSpace).mockResolvedValueOnce(["t7"]);
  vi.mocked(remoteSnapshot).mockResolvedValue({ machine, spaces: [] });
  await confirm();
  expect(manageRemoteSpace).toHaveBeenLastCalledWith("default", machine, {
    action: "close",
    space: "sp1",
    confirmed: true,
  });
  expect(onClosed).toHaveBeenCalledExactlyOnceWith("sp1");
  expect(toast.warning).toHaveBeenCalledOnce();
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(row("sp1")).toBeNull();
});

it("saves a color and restores the automatic one", async () => {
  const pick = async (color: string) => {
    await rightClick("sp1");
    await click("herdr.spaceColor");
    await click(`herdr.spaceColors.${color}`);
  };
  const avatar = () => row("sp1").querySelector<HTMLElement>("span")!;
  await pick("teal");
  expect(Object.values(JSON.parse(stored!))).toEqual(["teal"]);
  expect(avatar().style.color).not.toBe("");
  await pick("default");
  expect(JSON.parse(stored!)).toEqual({});
  expect(avatar().style.color).toBe("");
  await pick("blue");
  await act(() =>
    forgetMachineSpaceColors("default", { ...machine, id: "other" }),
  );
  expect(Object.values(JSON.parse(stored!))).toEqual(["blue"]);
  await act(() => forgetMachineSpaceColors("default", machine));
  expect(JSON.parse(stored!)).toEqual({});
});

it("hides standalone terminals until asked and offers only color for them", async () => {
  expect(row("sp1")).not.toBeNull();
  expect(row(standaloneSpace)).toBeNull();
  await render(true);
  await rightClick(standaloneSpace);
  expect(button("herdr.spaceColor")).toBeDefined();
  expect(button("herdr.renameSpace")).toBeUndefined();
  expect(button("herdr.closeSpace")).toBeUndefined();
});

it("says so when a machine only has hidden standalone terminals", async () => {
  await act(async () =>
    publishRemoteState(remoteScope({ session: "default", machine }), {
      value: { machine, spaces: [space(standaloneSpace, "")] },
    }),
  );
  expect(host.querySelector('[role="status"]')!.textContent).toBe(
    "herdr.remote.standaloneHidden",
  );
  await render(true);
  expect(row(standaloneSpace)).not.toBeNull();
  expect(host.querySelector('[role="status"]')).toBeNull();
});

it("shares a color lookup when several machines mount together", async () => {
  vi.mocked(getSettings).mockClear();
  await act(async () =>
    root.render(
      <>
        {["a", "b", "c"].map((id) => (
          <RemoteMachineGroup
            key={id}
            machine={{ ...machine, id }}
            session="shared"
            showStandalone={false}
            active={false}
            folded
            onFold={vi.fn()}
            onOpen={onOpen}
            onClosed={onClosed}
            onCreate={vi.fn()}
          />
        ))}
      </>,
    ),
  );
  expect(getSettings).toHaveBeenCalledTimes(1);
});
