// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { getAgentIconSrc } from "../../../../lib/agentIcons";
import { HerdrAgentList } from "../HerdrAgentList";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it.each([
  ["claude", "claude_code"],
  ["codex", "codex"],
])("shows the brand icon for a running %s agent", async (agent, iconKey) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <HerdrAgentList
          agents={[
            {
              pane_id: "pane",
              workspace_id: "workspace",
              tab_id: "tab",
              terminal_id: "terminal",
              cwd: null,
              focused: false,
              revision: 1,
              agent_status: "idle",
              agent,
              name: null,
              agent_session: null,
            },
          ]}
          workspaces={[]}
          grouped
          busy={false}
          onToggleGrouping={vi.fn()}
          open={vi.fn()}
        />,
      ),
    );
    const src = getAgentIconSrc(iconKey);
    expect(src).toBeTruthy();
    expect(host.querySelector("img")?.getAttribute("src")).toBe(src);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
