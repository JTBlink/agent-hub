import type { TFunction } from "i18next";
import * as api from "./tauri";
import type { ProjectSkill } from "./tauri";
import { getErrorMessage } from "./error";
import type { ProjectSkillEntry } from "./projectSkillEntries";

const UPLOADABLE: ReadonlySet<ProjectSkill["sync_status"]> = new Set([
  "project_only",
  "project_newer",
  "diverged",
]);

/** Statuses where the project holds something the center lacks. */
export function canUploadToCenter(status: ProjectSkill["sync_status"]) {
  return UPLOADABLE.has(status);
}

/** Project copies of one skill that hold the same bytes. */
export interface SkillContentVersion {
  key: string;
  /** Copies holding this content; the first stands for all of them. */
  variants: ProjectSkill[];
  lastModifiedAt: number | null;
}

/** The agents holding one version, e.g. "Codex · Hermes Agent". */
export function versionAgentNames(version: SkillContentVersion) {
  return version.variants
    .map((variant) => variant.agent_display_name)
    .join(" · ");
}

/**
 * Group copies by content, newest first. Agents linked to one directory or
 * holding identical copies form a single version, so they never count as a
 * conflict with each other. A copy without a fingerprint stands alone.
 */
export function groupVariantsByContent(
  variants: ProjectSkill[],
): SkillContentVersion[] {
  const versions = new Map<string, SkillContentVersion>();
  for (const variant of variants) {
    const key = variant.content_hash ?? `path:${variant.agent}:${variant.path}`;
    const version = versions.get(key) ?? {
      key,
      variants: [],
      lastModifiedAt: null,
    };
    version.variants.push(variant);
    const modified = variant.last_modified_at ?? null;
    if (
      modified !== null &&
      (version.lastModifiedAt === null || modified > version.lastModifiedAt)
    ) {
      version.lastModifiedAt = modified;
    }
    versions.set(key, version);
  }
  return [...versions.values()].sort(
    (a, b) => (b.lastModifiedAt ?? -1) - (a.lastModifiedAt ?? -1),
  );
}

/**
 * Decide whether "update center" can run without asking.
 *
 * in_sync is the only status that proves a copy holds nothing of its own: it
 * is a content-hash match. center_newer does NOT prove it (it is reached only
 * after the hashes differed, then picks a side by mtime) and project_only was
 * never pushed. So every other copy may carry unique content. When those
 * copies hold one content between them, uploading it loses nothing and runs
 * at once. Only differing contents need the user to pick one, because the
 * others are overwritten by the upload.
 */
export function planCenterUpload(
  skill: Pick<ProjectSkillEntry, "variants" | "primaryVariant">,
):
  | { kind: "upload"; winner: ProjectSkill }
  | { kind: "choose"; versions: SkillContentVersion[] } {
  const unproven = skill.variants.filter(
    (variant) => variant.sync_status !== "in_sync",
  );
  const versions = groupVariantsByContent(unproven);
  if (versions.length > 1) return { kind: "choose", versions };
  return {
    kind: "upload",
    winner: versions[0]?.variants[0] ?? skill.primaryVariant,
  };
}

/**
 * The copies to overwrite so every agent holds the winner's content: one per
 * real directory, skipping directories that already hold it.
 *
 * Agents often share one directory through symlinks. Writing the directory
 * itself updates every link at once, whereas restoring a link replaces it
 * with one into the personal library. So a directory reached only through
 * links is left alone: it lives outside the project's own copies.
 */
export function copiesToRealign(
  variants: ProjectSkill[],
  winner: ProjectSkill,
): ProjectSkill[] {
  const realDir = (variant: ProjectSkill) => variant.real_path ?? variant.path;
  const winnerDir = realDir(winner);
  const byDir = new Map<string, ProjectSkill>();
  for (const variant of variants) {
    const dir = realDir(variant);
    if (variant === winner || dir === winnerDir || byDir.has(dir)) continue;
    if (variant.is_symlink) continue;
    if (winner.content_hash && variant.content_hash === winner.content_hash)
      continue;
    byDir.set(dir, variant);
  }
  return [...byDir.values()];
}

/**
 * Upload the winner, then overwrite the other copies with it. The overwrite
 * is forced: in the automatic path the remaining copies are in sync with the
 * old center and hold nothing of their own, and in the choice path the user
 * picked the winner knowing the rest are replaced.
 *
 * Realigning runs serially: two agents' roots can be symlinks onto one real
 * directory, and each restore rebuilds its target.
 */
export async function uploadAndAlignProjectSkill(
  projectId: string,
  skill: Pick<ProjectSkillEntry, "variants">,
  winner: ProjectSkill,
  targetGroup: string | undefined,
  t: TFunction,
): Promise<{ alignFailed: number }> {
  await uploadProjectSkillToGroup(projectId, winner, targetGroup, t);
  let alignFailed = 0;
  for (const variant of copiesToRealign(skill.variants, winner)) {
    try {
      await api.updateProjectSkillFromCenter(
        projectId,
        variant.relative_path,
        variant.agent,
        true,
      );
    } catch {
      alignFailed += 1;
    }
  }
  return { alignFailed };
}

/** Use the returned central ID so newly imported skills can also be grouped. */
export async function uploadProjectSkillToGroup(
  projectId: string,
  variant: Pick<ProjectSkill, "relative_path" | "agent">,
  targetGroup: string | undefined,
  t: TFunction,
): Promise<void> {
  const skillId = await api.updateProjectSkillToCenter(
    projectId,
    variant.relative_path,
    variant.agent,
  );
  if (targetGroup === undefined) return;
  try {
    if (targetGroup) {
      await api.setSkillGroupMembership([skillId], targetGroup, true);
    } else {
      const skills = await api.getManagedSkills();
      const skill = skills.find((item) => item.id === skillId);
      if (!skill) throw new Error(t("project.updateCenterTargetUnavailable"));
      for (const group of skill.skill_group_ids) {
        await api.setSkillGroupMembership([skillId], group, false);
      }
    }
  } catch (error) {
    throw new Error(
      t("project.updateCenterGroupFailed", {
        reason: getErrorMessage(error, t("common.error")),
      }),
    );
  }
}
