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
