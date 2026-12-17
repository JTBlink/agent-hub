// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { ProjectSkillEntry } from "../../lib/projectSkillEntries";
import type { ProjectSkill } from "../../lib/tauri";
import { useProjectCenterUpload } from "../useProjectCenterUpload";

const api = vi.hoisted(() => ({
  updateProjectSkillToCenter: vi.fn(),
  updateProjectSkillFromCenter: vi.fn(),
  setSkillGroupMembership: vi.fn(),
  getManagedSkills: vi.fn(),
}));
vi.mock("../../lib/tauri", () => api);
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

type Upload = ReturnType<typeof useProjectCenterUpload>;
let root: Root;
let host: HTMLDivElement;
let upload: Upload;
const onChanged = vi.fn<() => Promise<void>>();

function Probe({ expose }: { expose: (value: Upload) => void }) {
  expose(
    useProjectCenterUpload({ projectId: "p", managedSkills: [], onChanged }),
  );
  return null;
}

function variant(agent: string, content_hash: string): ProjectSkill {
  return {
    name: "radar",
    dir_name: "radar",
    relative_path: "radar",
    description: null,
    path: `/p/.${agent}/skills/radar`,
    files: ["SKILL.md"],
    enabled: true,
    agent,
    agent_display_name: agent,
    tags: [],
    in_center: true,
    sync_status: "diverged",
    center_skill_id: "c",
    content_hash,
    last_modified_at: content_hash === "new" ? 2 : 1,
  };
}

function skill(variants: ProjectSkill[]) {
  return {
    id: "radar",
    name: "radar",
    status: "diverged",
    variants,
    primaryVariant: variants[0],
  } as ProjectSkillEntry;
}

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  api.updateProjectSkillToCenter.mockResolvedValue("c");
  api.updateProjectSkillFromCenter.mockResolvedValue(undefined);
  api.getManagedSkills.mockResolvedValue([{ id: "c", skill_group_ids: [] }]);
  onChanged.mockResolvedValue(undefined);
  host = document.createElement("div");
  root = createRoot(host);
  act(() =>
    root.render(
      <Probe
        expose={(value) => {
          upload = value;
        }}
      />,
    ),
  );
});

afterEach(() => act(() => root.unmount()));

it("uploads without asking when every copy holds one content", async () => {
  await act(() =>
    upload.request(skill([variant("agents", "a"), variant("claude", "a")])),
  );
  expect(upload.choice).toBeNull();
  expect(api.updateProjectSkillToCenter).toHaveBeenCalledOnce();
  expect(api.updateProjectSkillFromCenter).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledWith("project.updateCenterSuccess");
  expect(onChanged).toHaveBeenCalledOnce();
});

it("asks for a version when copies differ and uploads the chosen one", async () => {
  await act(() =>
    upload.request(skill([variant("claude", "old"), variant("codex", "new")])),
  );
  expect(api.updateProjectSkillToCenter).not.toHaveBeenCalled();
  expect(upload.choice?.versionKey).toBe("new");

  act(() => upload.selectVersion("old"));
  await act(async () => {
    await upload.confirm();
  });
  expect(api.updateProjectSkillToCenter).toHaveBeenCalledWith(
    "p",
    "radar",
    "claude",
  );
  expect(api.updateProjectSkillFromCenter).toHaveBeenCalledWith(
    "p",
    "radar",
    "codex",
    true,
  );
  expect(upload.choice).toBeNull();
  expect(toast.success).toHaveBeenCalledWith("project.updateCenterSuccess");
});

it("keeps the dialog open when the upload fails", async () => {
  api.updateProjectSkillToCenter.mockRejectedValue(new Error("locked"));
  await act(() =>
    upload.request(skill([variant("claude", "old"), variant("codex", "new")])),
  );
  let result: false | void = undefined;
  await act(async () => {
    result = await upload.confirm();
  });
  expect(result).toBe(false);
  expect(upload.choice).not.toBeNull();
  expect(upload.updatingSkill).toBeNull();
  expect(toast.error).toHaveBeenCalledWith("locked");
});

it("skips differing skills in a batch and survives a failed refresh", async () => {
  onChanged.mockRejectedValue(new Error("refresh failed"));
  await act(() =>
    upload.batch([
      skill([variant("claude", "old"), variant("codex", "new")]),
      { ...skill([variant("agents", "a")]), id: "other" },
    ]),
  );
  expect(api.updateProjectSkillToCenter).toHaveBeenCalledOnce();
  expect(toast.warning).toHaveBeenCalledWith(
    "project.batchUpdateCenterConflict",
  );
  expect(toast.error).toHaveBeenCalledWith("refresh failed");
  expect(upload.batchUpdating).toBe(false);
});
