// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- Product builds compile from their entry point and need the virtual module declaration.
/// <reference path="./bundledSkillCatalog.d.ts" />
import bundledSkills from "virtual:agent-hub-recommended-skills";
import { CONTENT_REPOSITORY } from "./distribution";
import {
  cancelGitPreview,
  previewGitInstall,
  type GitSkillPreview,
  type SkillsShSkill,
} from "./tauri";

const repositoryTree = `https://github.com/${CONTENT_REPOSITORY}/tree/main`;
const REFRESH_INTERVAL_MS = 5 * 60_000;
const FAILURE_RETRY_INTERVAL_MS = 30_000;

export interface RecommendedSkill extends SkillsShSkill {
  description: string | null;
  install_url: string;
  repo_path: string;
}

type Catalog = { skills: RecommendedSkill[]; error?: unknown };

function toRecommendedSkill({
  repo_path,
  name,
  description,
}: Pick<
  GitSkillPreview,
  "repo_path" | "name" | "description"
>): RecommendedSkill {
  const path = repo_path.split("/");
  const skillId = path.at(-1) || name;
  return {
    id: `${CONTENT_REPOSITORY}/${skillId}`,
    skill_id: skillId,
    name,
    source: CONTENT_REPOSITORY,
    description,
    installs: 0,
    repo_path,
    install_url: `${repositoryTree}/${path.map(encodeURIComponent).join("/")}`,
  };
}

/** The CLI skill ships with the app; the repository copy may describe another CLI version. */
const recommended = (
  skills: Pick<GitSkillPreview, "repo_path" | "name" | "description">[],
) =>
  skills
    .filter(({ repo_path }) => !repo_path.endsWith("/agent-hub-cli"))
    .map(toRecommendedSkill);

let catalog: Catalog = { skills: recommended(bundledSkills) };
let nextRefreshAt = 0;
let pendingCatalog: Promise<Catalog> | undefined;

export function getRecommendedSkills(): Catalog {
  return catalog;
}

export function refreshRecommendedSkills(force = false): Promise<Catalog> {
  if (pendingCatalog) return pendingCatalog;
  if (!force && Date.now() < nextRefreshAt) return Promise.resolve(catalog);

  pendingCatalog = previewGitInstall(`${repositoryTree}/skills`)
    .then(async ({ skills, temp_dir }) => {
      await cancelGitPreview(temp_dir);
      catalog = { skills: recommended(skills) };
      nextRefreshAt = Date.now() + REFRESH_INTERVAL_MS;
      return catalog;
    })
    .catch((error: unknown) => {
      catalog = { skills: catalog.skills, error };
      nextRefreshAt = Date.now() + FAILURE_RETRY_INTERVAL_MS;
      return catalog;
    })
    .finally(() => {
      pendingCatalog = undefined;
    });
  return pendingCatalog;
}
