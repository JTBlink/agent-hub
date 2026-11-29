// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CardActionMenu } from "../CardActionMenu";
import { TerminalAgentLaunchRows } from "./TerminalAgentLaunchRows";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("opens the scheme submenu and launches through its single entry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const launch = vi.fn();
  function Fixture() {
    return (
      <CardActionMenu
        label="新建标签"
        actions={[]}
        renderContent={(close) => (
          <TerminalAgentLaunchRows
            rows={[
              {
                id: "codex",
                label: "Codex",
                toolKey: "codex",
                schemes: {
                  default_id: "default",
                  items: [
                    { id: "default", name: "Automatic", instruction: "codex" },
                    {
                      id: "custom",
                      name: "用户自建",
                      instruction: "codex-yolo",
                    },
                  ],
                },
              },
            ]}
            disabled={false}
            close={close}
            onNew={launch}
          />
        )}
      />
    );
  }
  // Separate the phases: an outside-click listener can unmount a popup on mousedown.
  const mouse = async (button: HTMLButtonElement) => {
    await act(async () => {
      button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await act(async () => {
      button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      button.click();
    });
  };
  const labelled = (label: string) =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const custom = () =>
    [
      ...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    ].find((item) => item.textContent?.includes("用户自建"))!;
  try {
    await act(async () => root.render(<Fixture />));
    await mouse(labelled("新建标签"));
    const codex = labelled("terminal.new Codex");
    expect(labelled("terminal.openHerdr Codex")).toBeNull();
    await mouse(codex);
    expect(custom()).toBeTruthy();
    expect(labelled("terminal.openHerdr Codex · 用户自建")).toBeNull();
    await act(async () =>
      custom().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(document.activeElement).toBe(codex);
    expect(custom()).toBeUndefined();
    await mouse(codex);
    await mouse(custom());
    expect(launch).toHaveBeenCalledExactlyOnceWith(
      "codex",
      "custom",
      "用户自建",
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
