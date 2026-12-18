// @vitest-environment jsdom
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { createInstance } from "i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import zh from "../../i18n/zh.json";
import {
  createProjectLibraryStatus,
  createProjectSkill,
} from "../../../tests/fixtures/projectSkill";
import {
  AgentSidebarContext,
  useAgentContextSource,
  useAgentSidebarController,
} from "../../hooks/useAgentSidebar";
import { ProjectDetail } from "../ProjectDetail";

const app = vi.hoisted(() => ({
  projects: [
    {
      id: "project",
      name: "Demo project",
      path: "<workspace>/project",
      workspace_type: "project",
      supports_skill_toggle: true,
    },
  ],
  tools: [],
  skillGroups: [],
  managedSkills: [],
  refreshManagedSkills: vi.fn(),
  refreshSkillGroups: vi.fn(),
  refreshProjects: vi.fn(),
}));
vi.mock("../../context/AppContext", () => ({ useApp: () => app }));
vi.mock("../../lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/tauri")>()),
  getProjectSkills: async () => [
    createProjectSkill(),
    createProjectSkill({ agent: "codex", agent_display_name: "Codex" }),
    createProjectSkill({
      name: "release",
      dir_name: "release",
      relative_path: "release",
      path: "<workspace>/.agents/skills/release",
      enabled: false,
      center_skill_id: "release-id",
    }),
  ],
  getProjectLibraryStatus: async () => createProjectLibraryStatus(),
  getProjectAgentTargets: async () => [],
  getAllTags: async () => [],
}));
const i18n = createInstance();
await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
const t = i18n.t.bind(i18n);
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));

let container: HTMLDivElement;
let root: Root;
const captured: {
  sidebar?: ReturnType<typeof useAgentSidebarController>;
} = {};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

/** The terminal workspace that hosts the skills page registers its own context. */
function TerminalSource() {
  useAgentContextSource(() => ({ id: "terminal" }));
  return null;
}

function Workbench() {
  const sidebar = useAgentSidebarController();
  useLayoutEffect(() => {
    captured.sidebar = sidebar;
  });
  return (
    <AgentSidebarContext.Provider value={sidebar}>
      <TerminalSource />
      <ProjectDetail projectId="project" />
    </AgentSidebarContext.Provider>
  );
}

it("captures the project skills page instead of the terminal behind it", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<Workbench />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  const sidebar = captured.sidebar!;
  const request = sidebar.readContext(sidebar.route);
  expect(request).toMatchObject({
    id: "project-skills:project",
    subject: "Demo project · 项目技能",
    workspace: { projectId: "project", path: "<workspace>/project" },
  });
  expect(request?.sections?.[0]).toMatchObject({
    title: "项目技能",
    fields: [
      { label: "项目", value: "Demo project" },
      { label: "目录", value: "<workspace>/project" },
      { label: "可见条目", value: "2 / 2" },
    ],
    items: [
      { text: "demo · demo · 已启用：Claude Code, Codex" },
      { text: "release · release · 未启用" },
    ],
  });
});
