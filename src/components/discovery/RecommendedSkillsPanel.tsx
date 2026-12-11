import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CONTENT_REPOSITORY } from "../../lib/distribution";
import { getErrorMessage } from "../../lib/error";
import {
  getRecommendedSkills,
  refreshRecommendedSkills,
  type RecommendedSkill,
} from "../../lib/recommendedSkills";
import { RecommendedSkillCard } from "../RecommendedSkillCard";
import { StatusBanner } from "../StatusBanner";

interface RecommendedSkillsPanelProps {
  isInstalled: (skill: RecommendedSkill) => boolean;
  installing: string | null;
  onInstall: (skill: RecommendedSkill) => void;
}

export function RecommendedSkillsPanel({
  isInstalled,
  installing,
  onInstall,
}: RecommendedSkillsPanelProps) {
  const { t } = useTranslation();
  const [result, setResult] = useState(getRecommendedSkills);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void refreshRecommendedSkills(attempt > 0).then((catalog) => {
      if (active) setResult(catalog);
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  return (
    <div className="animate-in fade-in duration-300">
      <p className="mb-3 text-sm text-muted">
        {t("install.recommendedDesc", { repository: CONTENT_REPOSITORY })}
      </p>
      {"error" in result && (
        <div className="mb-3" role="status">
          <StatusBanner
            title={t("install.recommendedRefreshFailed")}
            description={getErrorMessage(
              result.error,
              t("common.requestFailed"),
            )}
            actionLabel={t("common.retry")}
            onAction={() => {
              setResult({ skills: result.skills });
              setAttempt((value) => value + 1);
            }}
          />
        </div>
      )}
      {result.skills.length === 0 ? (
        <p className="text-sm text-muted">{t("install.gitPreview.empty")}</p>
      ) : (
        <div className="workbench-catalog-grid">
          {result.skills.map((skill) => (
            <RecommendedSkillCard
              key={skill.install_url}
              skill={skill}
              isInstalled={isInstalled(skill)}
              installing={installing === skill.id}
              installDisabled={installing !== null}
              onInstall={onInstall}
            />
          ))}
        </div>
      )}
    </div>
  );
}
