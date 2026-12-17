import { createInstance } from "i18next";
import { beforeEach, expect, it, vi } from "vitest";
import zh from "../../i18n/zh.json";
import type { ManagedSkill, ProjectSkill } from "../tauri";

const api = vi.hoisted(() => ({
  updateProjectSkillToCenter: vi.fn(async () => "center-id"),
  updateProjectSkillFromCenter: vi.fn(async () => undefined),
  setSkillGroupMembership: vi.fn(async () => []),
  getManagedSkills: vi.fn(async (): Promise<ManagedSkill[]> => []),
}));
vi.mock("../tauri", () => api);

const {
  copiesToRealign,
  groupVariantsByContent,
  planCenterUpload,
  uploadAndAlignProjectSkill,
  uploadProjectSkillToGroup,
} = await import("../projectSkillUpload");

const i18n = createInstance();
await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
const t = i18n.t;

function variant(
  agent: string,
  overrides: Partial<ProjectSkill> = {},
): ProjectSkill {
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
    center_skill_id: "center-id",
    content_hash: "same",
    last_modified_at: 1,
    ...overrides,
  };
}

function entry(variants: ProjectSkill[]) {
  return { variants, primaryVariant: variants[0] };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.updateProjectSkillToCenter.mockResolvedValue("center-id");
  api.updateProjectSkillFromCenter.mockResolvedValue(undefined);
  api.setSkillGroupMembership.mockResolvedValue([]);
  api.getManagedSkills.mockResolvedValue([]);
});

it("uploads at once when every diverged copy holds the same content", () => {
  // Agents symlinked to one directory: all diverged, one content.
  const variants = ["agents", "claude", "codex", "hermes", "opencode"].map(
    (agent) => variant(agent),
  );
  const plan = planCenterUpload(entry(variants));
  expect(plan.kind).toBe("upload");
});

it("asks only when copies really differ, newest version first", () => {
  const variants = [
    variant("claude", { content_hash: "old", last_modified_at: 10 }),
    variant("codex", { content_hash: "new", last_modified_at: 20 }),
    variant("hermes", { content_hash: "new", last_modified_at: 15 }),
    variant("opencode", { sync_status: "in_sync", content_hash: "center" }),
  ];
  const plan = planCenterUpload(entry(variants));
  expect(plan.kind).toBe("choose");
  if (plan.kind !== "choose") return;
  expect(plan.versions.map((v) => v.key)).toEqual(["new", "old"]);
  expect(plan.versions[0].variants.map((v) => v.agent)).toEqual([
    "codex",
    "hermes",
  ]);
  expect(plan.versions[0].lastModifiedAt).toBe(20);
});

it("keeps copies without a fingerprint apart", () => {
  const versions = groupVariantsByContent([
    variant("claude", { content_hash: null }),
    variant("codex", { content_hash: null }),
  ]);
  expect(versions).toHaveLength(2);
});

it("realigns only the copies whose content differs from the upload", async () => {
  const winner = variant("agents");
  const same = variant("claude");
  const stale = variant("codex", { sync_status: "in_sync", content_hash: "x" });
  const result = await uploadAndAlignProjectSkill(
    "project",
    { variants: [winner, same, stale] },
    winner,
    undefined,
    t,
  );
  expect(result).toEqual({ alignFailed: 0 });
  expect(api.updateProjectSkillToCenter).toHaveBeenCalledWith(
    "project",
    "radar",
    "agents",
  );
  expect(api.updateProjectSkillFromCenter).toHaveBeenCalledTimes(1);
  expect(api.updateProjectSkillFromCenter).toHaveBeenCalledWith(
    "project",
    "radar",
    "codex",
    true,
  );
});

it("writes a shared directory once and never restores a symlink", () => {
  // .claude and .hermes link to .agents; the user chose the .codex copy.
  const shared = "/p/.agents/skills/radar";
  const agents = variant("agents", { content_hash: "old", real_path: shared });
  const claude = variant("claude", {
    content_hash: "old",
    real_path: shared,
    is_symlink: true,
  });
  const hermes = variant("hermes", {
    content_hash: "old",
    real_path: shared,
    is_symlink: true,
  });
  const winner = variant("codex", { content_hash: "new" });
  // A link to a directory no project copy owns is left as it is.
  const external = variant("opencode", {
    content_hash: "old",
    real_path: "/elsewhere/radar",
    is_symlink: true,
  });
  expect(
    copiesToRealign([claude, agents, hermes, winner, external], winner),
  ).toEqual([agents]);
});

it("skips copies that resolve to the winner's own directory", () => {
  const shared = "/p/.agents/skills/radar";
  const winner = variant("agents", { content_hash: null, real_path: shared });
  const linkedRoot = variant("claude", {
    content_hash: null,
    real_path: shared,
  });
  expect(copiesToRealign([winner, linkedRoot], winner)).toEqual([]);
});

it("counts copies that fail to realign", async () => {
  api.updateProjectSkillFromCenter.mockRejectedValueOnce(new Error("busy"));
  const winner = variant("agents");
  const result = await uploadAndAlignProjectSkill(
    "project",
    { variants: [winner, variant("codex", { content_hash: "x" })] },
    winner,
    undefined,
    t,
  );
  expect(result).toEqual({ alignFailed: 1 });
});

const target = { relative_path: "demo", agent: "claude_code" };

it("groups the actual returned central skill, including newly imported skills", async () => {
  api.updateProjectSkillToCenter.mockResolvedValue("uploaded-id");
  await uploadProjectSkillToGroup("project", target, "selected-group", t);
  expect(api.updateProjectSkillToCenter).toHaveBeenCalledWith(
    "project",
    "demo",
    "claude_code",
  );
  expect(api.setSkillGroupMembership).toHaveBeenCalledWith(
    ["uploaded-id"],
    "selected-group",
    true,
  );
});

it("leaves existing membership unchanged when no group selection is supplied", async () => {
  await uploadProjectSkillToGroup("project", target, undefined, t);
  expect(api.getManagedSkills).not.toHaveBeenCalled();
  expect(api.setSkillGroupMembership).not.toHaveBeenCalled();
});

it("removes existing membership when ungrouped is selected", async () => {
  api.updateProjectSkillToCenter.mockResolvedValue("uploaded-id");
  // Only the fields consumed by the upload flow are relevant to this fixture.
  api.getManagedSkills.mockResolvedValue([
    {
      id: "uploaded-id",
      skill_group_ids: ["old-group"],
    } as ManagedSkill,
  ]);
  await uploadProjectSkillToGroup("project", target, "", t);
  expect(api.setSkillGroupMembership).toHaveBeenCalledWith(
    ["uploaded-id"],
    "old-group",
    false,
  );
});

it("does not change membership when upload fails", async () => {
  api.updateProjectSkillToCenter.mockRejectedValue(new Error("upload failed"));
  await expect(
    uploadProjectSkillToGroup("project", target, "group", t),
  ).rejects.toThrow("upload failed");
  expect(api.setSkillGroupMembership).not.toHaveBeenCalled();
});

it("explains partial completion when membership cannot be saved", async () => {
  api.setSkillGroupMembership.mockRejectedValue(new Error("group missing"));
  await expect(
    uploadProjectSkillToGroup("project", target, "group", t),
  ).rejects.toThrow("技能已上传到中心，但设置技能组失败：group missing");
});
