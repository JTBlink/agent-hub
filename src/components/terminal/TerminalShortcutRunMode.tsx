import { herdrEnabled } from "@app/herdr";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { isCodexGoal, type ToolbarEntry } from "../../lib/terminalToolbar";
import { ThemedSelect } from "../ThemedSelect";

export function TerminalShortcutRunMode({
  entry,
  onChange,
}: {
  entry: ToolbarEntry;
  onChange: (changes: Partial<ToolbarEntry>) => void;
}) {
  const { t } = useTranslation();
  const helpId = useId();
  const agent = entry.action === "agent";
  const hasPrompt = agent && Boolean(entry.prompt?.trim());
  const goal = agent && isCodexGoal(entry.agent, entry.prompt);
  const canStartFresh = hasPrompt && entry.agent === "codex" && !goal;
  const mode = entry.dedicated_tab
    ? "dedicated"
    : entry.new_tab || goal
      ? "new-tab"
      : canStartFresh && entry.fresh_context
        ? "fresh-chat"
        : "reuse";
  const help = {
    dedicated: "terminalToolbar.dedicatedTabHelp",
    "fresh-chat": "terminalToolbar.freshContextRequirement",
    "new-tab": goal ? "terminalToolbar.goalRunModeHelp" : undefined,
    reuse: hasPrompt
      ? "terminalToolbar.reuseConversationHelp"
      : "terminalToolbar.useCurrentPaneHelp",
  }[mode];
  const needsPrompt = agent && !hasPrompt;

  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-3 py-2.5">
      <span className="min-w-0 flex-[1_1_8rem] py-2 text-sm">
        {t("terminalToolbar.runMode")}
      </span>
      <div className="min-w-0 flex-[2_1_16rem]">
        <ThemedSelect
          aria-label={t("terminalToolbar.runMode")}
          aria-describedby={help || needsPrompt ? helpId : undefined}
          value={mode}
          className="min-h-9"
          fitContent
          optionTrailing={(value) =>
            needsPrompt && (value === "dedicated" || value === "fresh-chat") ? (
              <span className="ml-auto shrink-0 whitespace-nowrap text-xs">
                {t("terminalToolbar.runModeNeedsPrompt")}
              </span>
            ) : undefined
          }
          onChange={({ target: { value } }) =>
            onChange({
              new_tab:
                value === "new-tab" || value === "dedicated" || undefined,
              dedicated_tab: value === "dedicated" || undefined,
              fresh_context: value === "fresh-chat" || undefined,
            })
          }
        >
          <option value="reuse" disabled={goal}>
            {t("terminalToolbar.useCurrentPane")}
          </option>
          <option value="new-tab">{t("terminalToolbar.newTab")}</option>
          {agent && (
            <>
              <option value="dedicated" disabled={!hasPrompt || !herdrEnabled}>
                {t("terminalToolbar.dedicatedTab")}
              </option>
              <option value="fresh-chat" disabled={!canStartFresh}>
                {t("terminalToolbar.freshContext")}
              </option>
            </>
          )}
        </ThemedSelect>
        {(help || needsPrompt) && (
          <p
            id={helpId}
            className="mt-1.5 text-xs leading-relaxed text-secondary"
          >
            {[
              help && t(help),
              needsPrompt && t("terminalToolbar.promptRunModesHint"),
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
      </div>
    </div>
  );
}
