import { AutomationLaunchSchemeField } from "./AutomationLaunchSchemeField";
import { herdrAgents } from "../lib/terminalAgents";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Settings, Terminal } from "lucide-react";
import { HelpTooltip } from "./HelpTooltip";
import { AgentIcon } from "./AgentIcon";
import {
  automationAgentOptions,
  herdrAgentKind,
  LEGACY_DEFAULT_AUTOMATION_AGENT,
  resolveAutomationAgent,
} from "../lib/automationAgents";
import {
  getAutomationTemplates,
  getToolStatus,
  type ToolInfo,
  type AutomationDraft,
  type AutomationScriptFile,
} from "../lib/tauri";
import { automationAgentConfig, automationPromptFile } from "../lib/automation";
import { PROMPT_VARIANTS_PATH } from "../lib/automationPrompts";
import { getErrorMessage } from "../lib/error";
import { useAgentLaunchSettings } from "../hooks/useAgentLaunchSettings";
import { ThemedSelect } from "./ThemedSelect";
import { herdrEnabled, AutomationHerdrFields } from "@app/herdr";
import { useNavigate } from "react-router-dom";

type Execution = Pick<AutomationDraft, "provider" | "content" | "files">;
const execution = ({
  provider,
  content,
  files,
}: AutomationDraft): Execution => ({ provider, content, files });

export function AutomationAgentField({
  draft,
  disabled,
  providerLocked,
  savedLegacyConfig,
  onChange,
  onPendingChange,
  onInactivePromptChange,
  onLaunchValidityChange,
  onOpenAgentSettings,
}: {
  onLaunchValidityChange?: (valid: boolean) => void;
  onOpenAgentSettings?: (agentKey: string) => void;
  draft: AutomationDraft;
  disabled: boolean;
  providerLocked: boolean;
  savedLegacyConfig?: string;
  onChange: (value: Partial<AutomationDraft>) => void;
  onPendingChange: (pending: boolean) => void;
  onInactivePromptChange: (prompt: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const config = automationAgentConfig(draft);
  const launch = useAgentLaunchSettings();
  const defaultAgentKey = launch.error
    ? ""
    : (launch.snapshot?.document.default_agent ?? "");
  const agent =
    draft.provider === "hermes" ? "native-hermes" : (config?.agent ?? "");
  const resolvedAgent =
    agent === "native-hermes"
      ? agent
      : resolveAutomationAgent(agent, defaultAgentKey);
  const resolvedChoice =
    (!herdrEnabled || draft.provider === "hermes") && resolvedAgent === "hermes"
      ? "native-hermes"
      : resolvedAgent;
  const [pending, setPending] = useState(false);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const choices = automationAgentOptions(tools)
    .filter((tool) => herdrEnabled || tool.kind === "hermes")
    .map((tool) => ({
      ...tool,
      value:
        (!herdrEnabled || draft.provider === "hermes") && tool.kind === "hermes"
          ? "native-hermes"
          : tool.kind,
    }));
  const selected = choices.find((tool) => tool.value === resolvedChoice);
  const unresolvedDefault =
    agent === LEGACY_DEFAULT_AUTOMATION_AGENT && !resolvedChoice;
  const loadingDefault = !launch.snapshot && !launch.error;
  const configured = tools.find(
    (tool) =>
      herdrAgentKind(tool.key) ===
      (resolvedChoice === "native-hermes" ? "hermes" : resolvedChoice),
  );
  const icon = (value: string) => {
    const tool =
      choices.find((item) => item.value === value) ??
      (value === resolvedChoice ? configured : undefined);
    return tool ? (
      <AgentIcon
        agentKey={tool.key}
        displayName={tool.display_name}
        className="h-5 w-5"
      />
    ) : (
      <Terminal className="h-4 w-4 text-muted" />
    );
  };
  const [error, setError] = useState<string | null>(null);
  const shell = useRef<Execution | null>(null);
  const herdr = useRef<Execution | null>(null);
  const prompt = useRef("");
  const promptVariants = useRef<AutomationScriptFile | null>(null);
  const mounted = useRef(false);
  const request = useRef(false);
  useEffect(() => {
    mounted.current = true;
    void getToolStatus().then(
      (value) => {
        if (mounted.current) setTools(value);
      },
      (cause) => {
        if (mounted.current) setError(getErrorMessage(cause, ""));
      },
    );
    return () => {
      mounted.current = false;
    };
  }, []);
  const choose = async (next: string) => {
    if (disabled || request.current || next === agent) return;
    if (
      providerLocked &&
      (draft.provider === "hermes") !== (next === "native-hermes")
    )
      return;
    request.current = true;
    setError(null);
    const currentPrompt =
      automationPromptFile(draft)?.content ??
      (draft.provider === "hermes" ? draft.content : prompt.current);
    prompt.current = currentPrompt;
    promptVariants.current =
      draft.files?.find((file) => file.path === PROMPT_VARIANTS_PATH) ??
      promptVariants.current;
    onInactivePromptChange(currentPrompt);
    if (config) herdr.current = execution(draft);
    else if (draft.provider === "system") shell.current = execution(draft);
    if (!next) {
      onChange({
        ...(shell.current ?? { provider: "system", content: "", files: [] }),
        ...(draft.schedule.kind === "custom"
          ? { schedule: { kind: "daily", hour: 9, minute: 0, weekdays: true } }
          : {}),
      });
      request.current = false;
      return;
    }
    if (next === "native-hermes") {
      onChange({
        provider: "hermes",
        content: currentPrompt,
        files: promptVariants.current ? [promptVariants.current] : [],
        ...(draft.schedule.kind === "manual"
          ? { schedule: { kind: "interval", minutes: 60 } }
          : {}),
      });
      request.current = false;
      return;
    }
    setPending(true);
    onPendingChange(true);
    try {
      let base = config ? execution(draft) : herdr.current;
      if (!base) {
        const catalog = await getAutomationTemplates(
          i18n.resolvedLanguage ?? i18n.language,
        );
        const starter =
          catalog.agent_starter ??
          catalog.templates.find((template) =>
            automationAgentConfig(template.draft),
          )?.draft;
        if (!starter) throw new Error(t("automation.agentStarterUnavailable"));
        base = execution(starter);
      }
      if (!mounted.current) return;
      onChange({
        provider: "system",
        content: base.content,
        files: [
          ...(base.files ?? [])
            .filter((file) => file.path !== PROMPT_VARIANTS_PATH)
            .map((file) => {
              if (file.path === "prompt.md" || file.path.endsWith("/prompt.md"))
                return { ...file, content: currentPrompt };
              if (
                file.path === "config/agent.json" ||
                file.path.endsWith("/config/agent.json")
              ) {
                const parsed: unknown = JSON.parse(file.content);
                if (
                  !parsed ||
                  typeof parsed !== "object" ||
                  Array.isArray(parsed)
                )
                  throw new Error(t("automation.agentStarterUnavailable"));
                const current = parsed as Record<string, unknown>;
                const runner = current.runner;
                if (
                  !runner ||
                  typeof runner !== "object" ||
                  Array.isArray(runner)
                )
                  throw new Error(t("automation.agentStarterUnavailable"));
                const nextConfig = {
                  ...current,
                  runner: {
                    ...(runner as Record<string, unknown>),
                    kind: next,
                  },
                  launch: { arguments: [] },
                };
                return {
                  ...file,
                  content: JSON.stringify(nextConfig, null, 2) + "\n",
                };
              }
              return file;
            }),
          ...(promptVariants.current ? [promptVariants.current] : []),
        ],
        ...(draft.schedule.kind === "custom"
          ? { schedule: { kind: "daily", hour: 9, minute: 0, weekdays: true } }
          : {}),
      });
    } catch (cause) {
      if (mounted.current)
        setError(getErrorMessage(cause, t("automation.saveFailed")));
    } finally {
      request.current = false;
      if (mounted.current) {
        setPending(false);
        onPendingChange(false);
      }
    }
  };
  return (
    <div className="space-y-2">
      <label className="block space-y-2">
        <span className="text-xs font-medium text-muted">
          {t("automation.optionalAgent")}
        </span>
        <ThemedSelect
          className="app-input w-full"
          leadingIcon={icon(resolvedChoice)}
          optionIcon={icon}
          checkPosition="after-label"
          menuFooterAction={{
            label: t("terminal.agentSettings"),
            icon: <Settings size={16} />,
            onSelect: () =>
              onOpenAgentSettings
                ? onOpenAgentSettings(configured?.key ?? resolvedChoice)
                : navigate("/settings#agents"),
          }}
          aria-label={t("automation.optionalAgent")}
          value={unresolvedDefault ? agent : resolvedChoice}
          disabled={disabled || pending}
          onChange={(event) => void choose(event.target.value)}
        >
          <option
            value=""
            disabled={providerLocked && draft.provider === "hermes"}
          >
            {t("automation.noAgent")}
          </option>
          {choices.map((tool) => (
            <option
              key={tool.key}
              value={tool.value}
              disabled={
                (tool.value === "native-hermes" &&
                  draft.schedule.kind === "daily_times") ||
                (providerLocked &&
                  (draft.provider === "hermes") !==
                    (tool.value === "native-hermes"))
              }
            >
              {tool.display_name}
            </option>
          ))}
          {unresolvedDefault && (
            <option value={agent} disabled hidden>
              {t(
                loadingDefault
                  ? "common.loading"
                  : "automation.legacyDefaultAgentUnavailable",
              )}
            </option>
          )}
          {resolvedChoice && !selected && (
            <option value={resolvedChoice} disabled>
              {configured?.display_name ?? resolvedChoice} ·{" "}
              {t("automation.agentUnavailable")}
            </option>
          )}
        </ThemedSelect>
      </label>
      <AutomationLaunchSchemeField
        draft={draft}
        launch={launch}
        savedLegacyConfig={savedLegacyConfig}
        canFollowDefaultAfterLegacySwitch={
          !!savedLegacyConfig &&
          !!selected &&
          agent !== LEGACY_DEFAULT_AUTOMATION_AGENT
        }
        agentKey={
          configured?.key ??
          herdrAgents.find((item) => item.id === resolvedChoice)?.toolKey ??
          resolvedChoice
        }
        disabled={disabled || pending}
        onChange={onChange}
        onValidityChange={onLaunchValidityChange}
        onOpenSettings={onOpenAgentSettings}
      />
      {pending && (
        <p role="status" className="text-xs text-muted">
          {t("common.loading")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <p className="text-xs leading-5 text-muted">
        {t(
          agent
            ? agent === "native-hermes"
              ? "automation.hermesHelp"
              : "automation.herdrExecutionHelp"
            : "automation.noAgentHelp",
        )}
      </p>
      {herdrEnabled && config && (
        <details className="pt-2">
          <summary className="cursor-pointer text-xs font-medium text-muted focus-visible:ring-2 focus-visible:ring-accent">
            {t("automation.advanced")}
            <span className="ml-2 inline-flex align-middle">
              <HelpTooltip label={t("automation.advancedHelpLabel")}>
                {t("automation.extraAgentArgumentsHelp")}
              </HelpTooltip>
            </span>
          </summary>
          <div className="mt-4 space-y-4">
            <AutomationHerdrFields
              draft={draft}
              disabled={disabled || pending}
              onChange={onChange}
            />
          </div>
        </details>
      )}
    </div>
  );
}
