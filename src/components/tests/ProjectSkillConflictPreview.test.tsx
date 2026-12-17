// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInstance } from "i18next";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import zh from "../../i18n/zh.json";
import type { ProjectSkill } from "../../lib/tauri";
import type { SkillContentVersion } from "../../lib/projectSkillUpload";

const i18n = createInstance();
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t, i18n }),
}));
const files: Record<string, string> = {
  claude: "---\nname: radar\n---\nold\n",
  codex: "---\nname: radar\n---\nnew\n",
};
const api = vi.hoisted(() => ({ getProjectSkillFiles: vi.fn() }));
vi.mock("../../lib/tauri", () => api);
const { ProjectSkillConflictPreview } =
  await import("../ProjectSkillConflictPreview");

beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
});

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeEach(() => {
  api.getProjectSkillFiles.mockImplementation(
    async (_p: string, _r: string, agent: string) => [
      { filename: "SKILL.md", content: files[agent] },
    ],
  );
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function variant(agent: string, name: string): ProjectSkill {
  return {
    name: "radar",
    dir_name: "radar",
    relative_path: "radar",
    description: null,
    path: `/p/${agent}/radar`,
    files: ["SKILL.md"],
    enabled: true,
    agent,
    agent_display_name: name,
    tags: [],
    in_center: true,
    sync_status: "diverged",
    center_skill_id: null,
  };
}

const versions: SkillContentVersion[] = [
  {
    key: "new",
    variants: [variant("codex", "Codex"), variant("hermes", "Hermes Agent")],
    lastModifiedAt: 2,
  },
  {
    key: "old",
    variants: [variant("claude", "Claude Code")],
    lastModifiedAt: 1,
  },
];

async function renderPreview(onSelectVersion = vi.fn()) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <ProjectSkillConflictPreview
        projectId="p"
        versions={versions}
        selectedKey="new"
        managedSkills={[]}
        skillGroups={[]}
        onSelectGroup={vi.fn()}
        onSelectVersion={onSelectVersion}
      />,
    );
  });
  return host;
}

it("lists each distinct content once and previews its difference", async () => {
  const onSelectVersion = vi.fn();
  const host = await renderPreview(onSelectVersion);

  const radios = host.querySelectorAll<HTMLInputElement>('input[type="radio"]');
  expect(radios).toHaveLength(2);
  expect(radios[0].checked).toBe(true);
  expect(host.textContent).toContain("Codex · Hermes Agent");
  expect(host.textContent).toContain("最新");
  expect(host.textContent).not.toContain("已分叉");
  expect(host.textContent).toContain("SKILL.md");
  expect(host.textContent).toContain("new");

  act(() => radios[1].click());
  expect(onSelectVersion).toHaveBeenCalledWith("old");
});

it("reports a preview that cannot be read instead of a false diff", async () => {
  api.getProjectSkillFiles.mockRejectedValue(new Error("unreadable"));
  const host = await renderPreview();
  expect(host.textContent).toContain("预览加载失败");
  expect(host.textContent).not.toContain("SKILL.md");
  expect(host.querySelectorAll('input[type="radio"]')).toHaveLength(2);
});
