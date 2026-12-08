// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CardActionMenu } from "../CardActionMenu";
import { TerminalAgentLaunchRows } from "./TerminalAgentLaunchRows";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("opens the scheme submenu and launches at the chosen destination", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const launch = vi.fn();
  const launchHerdr = vi.fn();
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
            onHerdr={launchHerdr}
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
    expect(labelled("terminal.openHerdr Codex")).toBeTruthy();
    await mouse(codex);
    expect(custom()).toBeTruthy();
    expect(labelled("terminal.openHerdr Codex · 用户自建")).toBeTruthy();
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
    expect(launchHerdr).not.toHaveBeenCalled();
    await mouse(labelled("新建标签"));
    const herdr = labelled("terminal.openHerdr Codex");
    await act(async () =>
      herdr.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      ),
    );
    const firstHerdrScheme = labelled("terminal.openHerdr Codex · Automatic");
    expect(document.activeElement).toBe(firstHerdrScheme);
    await act(async () =>
      firstHerdrScheme.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(document.activeElement).toBe(herdr);
    await mouse(herdr);
    expect(custom()).toBeTruthy();
    await mouse(labelled("terminal.openHerdr Codex · 用户自建"));
    expect(launchHerdr).toHaveBeenCalledExactlyOnceWith(
      "codex",
      "custom",
      "用户自建",
    );
    expect(launch).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
