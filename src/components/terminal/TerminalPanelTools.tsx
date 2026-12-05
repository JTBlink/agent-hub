import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SkillIcon } from "../SkillIcon";
import { herdrEnabled } from "@app/herdr";

interface Props {
  showTerminalActions?: boolean;
  hasTerminal: boolean;
  herdrBusy: boolean;
  updateVersion?: string;
  onHerdrUpgrade?: () => void;
  onProjectSkills?: () => void;
}

/** Compact controls for the terminal and project tools. */
export function TerminalPanelTools({
  showTerminalActions = true,
  hasTerminal,
  herdrBusy,
  updateVersion,
  onHerdrUpgrade,
  onProjectSkills,
}: Props) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center gap-1">
      {showTerminalActions &&
        herdrEnabled &&
        updateVersion &&
        onHerdrUpgrade && (
          <button
            type="button"
            aria-label={t("terminal.herdrUpdateAvailable", {
              version: updateVersion,
            })}
            title={t("terminal.herdrUpdateAvailable", {
              version: updateVersion,
            })}
            disabled={!hasTerminal || herdrBusy}
            className="app-button-ghost flex h-7 w-7 items-center rounded px-1.5"
            onClick={onHerdrUpgrade}
          >
            <Download size={14} aria-hidden="true" />
          </button>
        )}
      {onProjectSkills && (
        <button
          type="button"
          className="app-button-ghost flex h-7 w-7 items-center justify-center rounded"
          aria-label={t("worktree.projectSkills")}
          title={t("worktree.projectSkills")}
          onClick={onProjectSkills}
        >
          <SkillIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}
