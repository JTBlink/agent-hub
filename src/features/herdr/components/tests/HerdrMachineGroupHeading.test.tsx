// @vitest-environment jsdom
import { sshHosts } from "../../remote/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { HerdrMachineGroupHeading } from "../HerdrMachineGroupHeading";
import { localMachineLabel } from "../../remote/machineStatus";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn(async () => {}),
}));
vi.mock("../../remote/api", () => ({
  sshHosts: vi.fn(async () => [{ alias: "runner", hostname: "2001:db8::1" }]),
  machineIdentity: vi.fn(async () => ({
    ip_addresses: ["192.0.2.8", "2001:db8::1"],
  })),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it.each([
  [" host.local. ", "本机 · host", "host", 0],
  [" host.local. ", "本机 · host", "192.0.2.8", 1],
  [undefined, "runner", "2001:db8::1", 2],
  [undefined, "runner", "192.0.2.42", 2, "ssh://user@192.0.2.42:2222"],
  [undefined, "runner", "2001:db8::2", 2, "user@[2001:db8::2]:22"],
  [undefined, "runner", "host.example", 1, "host.example"],
  [undefined, "runner", "user@runner", 1],
  ["", "本机", undefined, 0],
  [undefined, "runner", "runner", 0],
])(
  "copies the selected value without toggling the group for %s",
  async (hostname, label, expected, index, target = "user@runner") => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.mocked(writeText).mockClear();
    const host = document.createElement("div");
    const root = createRoot(host);
    const fold = vi.fn();
    const machine = localMachineLabel("本机", hostname);
    const local = hostname !== undefined;
    try {
      act(() =>
        root.render(
          <HerdrMachineGroupHeading
            session="default"
            machine={
              local
                ? undefined
                : {
                    id: "r",
                    name: "runner",
                    target,
                    state: "connected",
                    session: null,
                    version: "",
                    why: null,
                    keeps_running_after_logout: null,
                    temporary: false,
                  }
            }
            local={local}
            name={local ? machine.label : "runner"}
            copyName={machine.name}
            listId="group"
            folded
            connected
            status="online"
            onFold={fold}
          />,
        ),
      );
      const button = host.querySelector("button")!;
      expect(button.textContent).toBe(label);
      const openMenu = () =>
        act(async () => {
          button.dispatchEvent(
            new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
          );
        });
      await openMenu();
      expect(writeText).not.toHaveBeenCalled();
      const actions = document.querySelectorAll<HTMLButtonElement>(
        '[role="menu"] button',
      );
      if (!local)
        expect(actions).toHaveLength(target === "host.example" ? 2 : 3);
      const action = actions[index];
      expect(action.disabled).toBe(!expected);
      await act(async () => action.click());
      if (expected) expect(writeText).toHaveBeenCalledExactlyOnceWith(expected);
      else expect(writeText).not.toHaveBeenCalled();
      if (!local && target === "user@runner" && index === 2) {
        vi.mocked(sshHosts).mockImplementationOnce(() => new Promise(() => {}));
        await openMenu();
        expect(document.querySelectorAll('[role="menu"] button')).toHaveLength(
          2,
        );
      }
      expect(fold).not.toHaveBeenCalled();
      act(() => button.click());
      expect(fold).toHaveBeenCalledOnce();
    } finally {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);
