// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  readSidebarBinding,
  saveSidebarBinding,
} from "../agentSidebarBindings";
import type { AgentSidebarTerminalTarget } from "../agentSidebarLaunch";

const destination: AgentSidebarTerminalTarget = {
  key: "contributions-demo",
  agent: "codex",
  path: "/projects/demo",
  projectId: "demo",
};
const target = {
  session: "default",
  workspace_id: "hc:workspace",
  pane_id: "hc:agent",
  terminal_id: "hc:instance",
  revision: 1,
  agent_session: null,
};
const result = {
  attachment: {
    project_id: "demo",
    path: destination.path,
    target,
    title: "private title",
  },
  warning: null,
  launchCommand: { argv: ["private command"], prompt_omitted: true },
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("restores only confirmed window-specific locators and omits launch details", () => {
  saveSidebarBinding(destination.key, result);
  expect(localStorage.getItem("agent-hub:sidebar-agents")).not.toContain(
    "private",
  );
  expect(readSidebarBinding(destination)?.attachment.target).toEqual(target);
  expect(
    readSidebarBinding({ ...destination, projectId: "other" }),
  ).toBeUndefined();
  expect(
    readSidebarBinding({ ...destination, path: "/another" }),
  ).toBeUndefined();
  saveSidebarBinding("uncertain", { ...result, warning: "check delivery" });
  expect(
    readSidebarBinding({ ...destination, key: "uncertain" }),
  ).toBeUndefined();
});

it("treats corrupt data as missing and tolerates storage errors after delivery", () => {
  localStorage.setItem("agent-hub:sidebar-agents", "invalid");
  expect(readSidebarBinding(destination)).toBeUndefined();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage unavailable");
  });
  expect(() => saveSidebarBinding(destination.key, result)).not.toThrow();
});

it("recovers an older contribution title-bar binding only for its original destination", () => {
  const key = (scope: string, agent = "codex") =>
    JSON.stringify([scope, destination.projectId, destination.path, agent]);
  saveSidebarBinding(key("workbench-agent:/contributions"), result);
  const lookup = (scope: string, agent?: string) =>
    readSidebarBinding({ ...destination, key: key(scope, agent) });
  expect(lookup("contributions")?.attachment.target).toEqual(target);
  expect(lookup("contributions", "claude")).toBeUndefined();
  expect(lookup("workbench-agent:/git")).toBeUndefined();
});

it("keeps equal pane identities in the Agent tab and project separate", () => {
  const save = (session: string) =>
    saveSidebarBinding(destination.key, {
      ...result,
      attachment: { ...result.attachment, target: { ...target, session } },
    });
  save("hc:sidebar");
  expect(readSidebarBinding(destination)).toBeUndefined();
  save("default");
  save("hc:other");
  expect(readSidebarBinding(destination)?.attachment.target).toEqual(target);
  expect(
    readSidebarBinding(destination, "hc:sidebar")?.attachment.target,
  ).toEqual({
    ...target,
    session: "hc:sidebar",
  });
});
