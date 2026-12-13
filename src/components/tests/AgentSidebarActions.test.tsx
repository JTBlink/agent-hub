// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AgentSidebarActions } from "../AgentSidebarActions";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function render(onAgentSettings?: () => void) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <AgentSidebarActions
        busy={false}
        contextLoading={false}
        onAgentSettings={onAgentSettings}
        onClose={() => {}}
      />,
    ),
  );
  return host.querySelector<HTMLButtonElement>(
    '[aria-label="agentSidebar.agentSettings"]',
  );
}

it("opens agent settings from the sidebar header", () => {
  const onAgentSettings = vi.fn();
  const button = render(onAgentSettings);
  act(() => button?.click());
  expect(onAgentSettings).toHaveBeenCalledOnce();
});

it("hides the settings entry without a target panel", () => {
  expect(render()).toBeNull();
});
