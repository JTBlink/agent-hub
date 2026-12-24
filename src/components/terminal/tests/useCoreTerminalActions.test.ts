import { expect, it } from "vitest";
import { createTerminalTab } from "../../../lib/terminalLayout";
import { openCorePane } from "../useCoreTerminalActions";

it.each(["horizontal", "vertical"] as const)(
  "maps a %s split to a distinct Herdr Core terminal",
  (direction) => {
    const tab = createTerminalTab("project", undefined, "/workspace");
    const first = {
      session: "default",
      workspace_id: "hc:workspace",
      pane_id: "hc:t1",
      terminal_id: "hc:identity-one",
      revision: 0,
      agent_session: null,
    };
    tab.paneAttachments = {
      [tab.activePane]: {
        project_id: "project",
        path: "/workspace",
        target: first,
      },
    };
    const second = {
      ...first,
      pane_id: "hc:t2",
      terminal_id: "hc:identity-two",
    };
    const result = openCorePane(tab, "new-pane", second, direction);
    expect(result.activePane).toBe("new-pane");
    expect(result.layout).toEqual({
      direction,
      children: [{ pane: tab.activePane }, { pane: "new-pane" }],
    });
    expect(result.paneAttachments?.[tab.activePane]?.target).toEqual(first);
    expect(result.paneAttachments?.["new-pane"]?.target).toEqual(second);
  },
);
