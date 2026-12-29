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
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it.each([
  [" host.local. ", "本机 · host", "host"],
  ["", "本机", undefined],
  [undefined, "runner", "runner"],
])(
  "copies the machine name without toggling the group for %s",
  async (hostname, label, expected) => {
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
