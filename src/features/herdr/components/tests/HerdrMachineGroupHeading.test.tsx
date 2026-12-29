// @vitest-environment jsdom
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
  [undefined, "runner", "2001:db8::1", 3],
  [undefined, "runner", "user@runner", 1],
  ["", "本机", undefined, 0],
  [undefined, "runner", "runner", 0],
])(
  "copies the machine name without toggling the group for %s",
  async (hostname, label, expected, index) => {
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
                    target: "user@runner",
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
      await act(async () => {
        button.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        );
      });
      expect(writeText).not.toHaveBeenCalled();
      const action = document.querySelectorAll<HTMLButtonElement>(
        '[role="menu"] button',
      )[index];
      expect(action.disabled).toBe(!expected);
      await act(async () => action.click());
      if (expected) expect(writeText).toHaveBeenCalledExactlyOnceWith(expected);
      else expect(writeText).not.toHaveBeenCalled();
      expect(fold).not.toHaveBeenCalled();
      act(() => button.click());
      expect(fold).toHaveBeenCalledOnce();
    } finally {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);
