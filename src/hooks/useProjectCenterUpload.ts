import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getErrorMessage } from "../lib/error";
import type { ProjectSkillEntry } from "../lib/projectSkillEntries";
import {
  canUploadToCenter,
  planCenterUpload,
  uploadAndAlignProjectSkill,
  type SkillContentVersion,
} from "../lib/projectSkillUpload";
import type { ManagedSkill, ProjectSkill } from "../lib/tauri";

export interface CenterUploadChoice {
  skill: ProjectSkillEntry;
  versions: SkillContentVersion[];
  versionKey: string;
  group?: string;
}

/**
 * "Update center" for project skills. Copies that hold one content upload and
 * sync every agent at once; only copies with differing content ask which one
 * to keep.
 */
export function useProjectCenterUpload({
  projectId,
  managedSkills,
  onChanged,
}: {
  projectId: string | undefined;
  managedSkills: Pick<ManagedSkill, "id" | "skill_group_ids">[];
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [updatingSkill, setUpdatingSkill] = useState<string | null>(null);
  const [batchUpdating, setBatchUpdating] = useState(false);
  const [choice, setChoice] = useState<CenterUploadChoice | null>(null);

  const reportResult = (name: string, alignFailed: number) => {
    if (alignFailed > 0) {
      toast.warning(
        t("project.updateCenterAlignFailed", { name, count: alignFailed }),
      );
    } else {
      toast.success(t("project.updateCenterSuccess", { name }));
    }
  };

  /** Upload the planned winner without asking; group membership is kept. */
  const uploadPlanned = (
    id: string,
    skill: ProjectSkillEntry,
    winner: ProjectSkill,
  ) => uploadAndAlignProjectSkill(id, skill, winner, undefined, t);

  const refresh = async () => {
    try {
      await onChanged();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, t("common.error")));
    }
  };

  const request = async (skill: ProjectSkillEntry) => {
    if (!projectId) return;
    const plan = planCenterUpload(skill);
    if (plan.kind === "choose") {
      setChoice({
        skill,
        versions: plan.versions,
        versionKey: plan.versions[0].key,
      });
      return;
    }
    setUpdatingSkill(skill.id);
    try {
      const { alignFailed } = await uploadPlanned(
        projectId,
        skill,
        plan.winner,
      );
      reportResult(skill.name, alignFailed);
      await refresh();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, t("common.error")));
    } finally {
      setUpdatingSkill(null);
    }
  };

  /** Returns false to keep the dialog open after a failure. */
  const confirm = async (): Promise<false | void> => {
    const winner = choice?.versions.find(
      (version) => version.key === choice.versionKey,
    )?.variants[0];
    if (!choice || !winner || !projectId) return false;
    setUpdatingSkill(choice.skill.id);
    try {
      const currentGroup = managedSkills.find(
        (skill) => skill.id === winner.center_skill_id,
      )?.skill_group_ids[0];
      const { alignFailed } = await uploadAndAlignProjectSkill(
        projectId,
        choice.skill,
        winner,
        choice.group ?? currentGroup ?? "",
        t,
      );
      reportResult(choice.skill.name, alignFailed);
      setChoice(null);
      await refresh();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, t("common.error")));
      return false;
    } finally {
      setUpdatingSkill(null);
    }
  };

  const batch = async (skills: ProjectSkillEntry[]) => {
    if (!projectId) return;
    setBatchUpdating(true);
    let updated = 0;
    let failed = 0;
    let conflicting = 0;
    try {
      for (const skill of skills) {
        if (!canUploadToCenter(skill.status)) continue;
        const plan = planCenterUpload(skill);
        // Differing copies need a choice per skill, so a batch skips them
        // without writing anything.
        if (plan.kind === "choose") {
          conflicting += 1;
          continue;
        }
        try {
          const { alignFailed } = await uploadPlanned(
            projectId,
            skill,
            plan.winner,
          );
          // The upload landed but a copy did not realign, so the skill is not
          // fully in sync: count it as failed rather than a clean success.
          if (alignFailed > 0) failed += 1;
          else updated += 1;
        } catch {
          failed += 1;
        }
      }
      if (updated > 0) {
        toast.success(t("project.batchUpdatedCenter", { count: updated }));
      }
      if (conflicting > 0) {
        toast.warning(
          t("project.batchUpdateCenterConflict", { count: conflicting }),
        );
      }
      if (failed > 0) {
        toast.error(t("project.batchUpdateCenterFailed", { count: failed }));
      }
      await refresh();
    } finally {
      setBatchUpdating(false);
    }
  };

  return {
    updatingSkill,
    batchUpdating,
    choice,
    request,
    confirm,
    batch,
    cancel: () => setChoice(null),
    selectVersion: (versionKey: string) =>
      setChoice((current) => current && { ...current, versionKey }),
    selectGroup: (group: string) =>
      setChoice((current) => current && { ...current, group }),
  };
}
