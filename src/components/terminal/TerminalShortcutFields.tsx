import { useEffect, useRef } from "react";
import { ChevronDown, Copy, Trash2 } from "lucide-react";
import { herdrEnabled } from "@app/herdr";
import { useTranslation } from "react-i18next";
import type { AgentLaunchSchemes } from "../../lib/agentLaunchConfig";
import {
  isToolbarLaunch,
  toolbarTextLimit,
  type ToolbarEntry,
} from "../../lib/terminalToolbar";
import { cn } from "../../utils";
import { SingleChoiceGroup } from "../SingleChoiceGroup";
import { ThemedSelect } from "../ThemedSelect";
import { TerminalShortcutIcon } from "./TerminalShortcutIcon";
import { toolbarIcons } from "./terminalToolbarIcons";

export function TerminalShortcutFields({
  entry,
  agents,
  projects,
  projectId,
  schemes,
  label,
  focusName,
  invalid,
  projectOverride,
  removeLabel,
  update,
  duplicate,
  remove,
  manage,
}: {
  entry: ToolbarEntry;
  agents: ToolbarEntry[];
  projects: readonly { id: string; name: string }[];
  projectId?: string;
  schemes?: AgentLaunchSchemes;
  label: (entry: ToolbarEntry) => string;
  focusName: boolean;
  invalid: boolean;
  projectOverride?: boolean;
  removeLabel?: string;
  update: (changes: Partial<ToolbarEntry>) => void;
  duplicate?: () => void;
  remove: () => void;
  manage: () => void;
}) {
  const { t } = useTranslation();
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusName) name.current?.focus({ preventScroll: true });
  }, [focusName]);
  const isAgent = entry.action === "agent";
  const isCommand = entry.action === "command";
  const launch = isToolbarLaunch(entry);
  const agentId = entry.agent ?? "";
  const selectedAgent = agents.find(({ agent }) => agent === agentId);
  const project = entry.project_id ?? "";
  const text = isCommand ? entry.command : entry.prompt;
  const bodyLabel = t(
    isCommand ? "terminalToolbar.commandBody" : "terminalToolbar.prompt",
  );
  const canSelectAgent =
    agents.length > 1 || (agents.length === 1 && !selectedAgent);
  const canSelectScheme = !!entry.scheme_id || (schemes?.items.length ?? 0) > 1;
  const iconChoices = [
    ...(isAgent ? ["agent"] : []),
    ...toolbarIcons.map(({ id }) => id),
  ];
  const hasScope = launch && (projects.length > 0 || !!project);
  const hasPrompt = isAgent && !!entry.prompt?.trim();
  const canStartFresh = hasPrompt && agentId === "codex";
  const canUseDedicated = hasPrompt && herdrEnabled;
  const runMode = entry.dedicated_tab
    ? "dedicated"
    : entry.new_tab
      ? "new-tab"
      : canStartFresh && entry.fresh_context
        ? "fresh-chat"
        : "reuse";
  const title = label(entry);

  return (
    <section
      className="min-w-0 space-y-3"
      aria-label={t("terminalToolbar.details")}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border-subtle pb-2">
        <h3 className="flex min-w-0 flex-1 items-center gap-2 text-base font-semibold">
          <TerminalShortcutIcon
            entry={entry}
            markAgent
            markOverride={projectOverride}
          />
          <span className="truncate" title={title}>
            {title}
          </span>
        </h3>
        <div className="flex shrink-0 gap-1">
          {duplicate && (
            <button
              type="button"
              className="app-button-ghost min-h-8 text-xs"
              onClick={duplicate}
            >
              <Copy size={14} aria-hidden="true" />
              {t("terminalToolbar.duplicate")}
            </button>
          )}
          <button
            type="button"
            className="app-button-ghost min-h-8 text-xs text-danger"
            onClick={remove}
          >
            <Trash2 size={14} aria-hidden="true" />
            {removeLabel ?? t("terminalToolbar.remove")}
          </button>
        </div>
      </div>
      {invalid && (
        <p role="alert" className="text-sm text-danger">
          {t("terminalToolbar.invalidCommand")}
        </p>
      )}
      <div
        className={cn(
          "grid items-start gap-3",
          launch
            ? "sm:grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)_auto]"
            : "sm:grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)]",
        )}
      >
        <label className="block min-w-0 space-y-1 text-sm">
          <span>{t("terminalToolbar.name")}</span>
          <input
            ref={name}
            value={entry.label}
            placeholder={
              isCommand
                ? t("terminalToolbar.commandBody")
                : label({ ...entry, label: "" })
            }
            maxLength={80}
            className="app-input min-h-9 w-full"
            onChange={(event) => update({ label: event.target.value })}
          />
        </label>
        <div className="min-w-0 space-y-1 text-sm">
          <div>{t("terminalToolbar.icon")}</div>
          <ThemedSelect
            aria-label={t("terminalToolbar.icon")}
            value={entry.icon}
            className="min-h-9 w-full gap-2"
            fitContent
            singleLineOptions
            leadingIcon={<TerminalShortcutIcon entry={entry} />}
            optionIcon={(icon) => (
              <TerminalShortcutIcon entry={{ ...entry, icon }} />
            )}
            onChange={(event) => update({ icon: event.target.value })}
          >
            {!iconChoices.includes(entry.icon) && (
              <option value={entry.icon} disabled>
                {t("terminalToolbar.icon")}
              </option>
            )}
            {iconChoices.map((icon) => (
              <option key={icon} value={icon}>
                {t(`terminalToolbar.icons.${icon}`)}
              </option>
            ))}
          </ThemedSelect>
        </div>
        {launch && (
          <div className="space-y-1 text-sm">
            <div>{t("terminalToolbar.type")}</div>
            <div className="w-fit rounded-md border border-border-subtle bg-bg-secondary p-0.5">
              <SingleChoiceGroup
                label={t("terminalToolbar.type")}
                value={isCommand ? "command" : "agent"}
                options={[
                  {
                    value: "command",
                    label: t("terminalToolbar.shellCommand"),
                  },
                  { value: "agent", label: t("terminalToolbar.agent") },
                ]}
                onChange={(action) => {
                  if (action === entry.action) return;
                  update(
                    action === "agent"
                      ? {
                          action,
                          icon: "agent",
                          agent: agents[0]?.agent,
                          target: "embedded",
                          prompt: text,
                          command: undefined,
                        }
                      : {
                          action,
                          icon: "terminal",
                          command: text,
                          agent: undefined,
                          target: undefined,
                          scheme_id: undefined,
                          prompt: undefined,
                          fresh_context: undefined,
                          dedicated_tab: undefined,
                        },
                  );
                }}
              />
            </div>
          </div>
        )}
      </div>
      {isAgent && (
        <div
          className={cn(
            "grid items-end gap-3",
            canSelectScheme && "sm:grid-cols-2",
          )}
        >
          <div className="min-w-0 space-y-1 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span>{t("terminalToolbar.agent")}</span>
              {!!agentId && !canSelectScheme && (
                <button
                  type="button"
                  className="app-button-ghost min-h-7 text-xs text-accent"
                  onClick={manage}
                >
                  {t("terminalToolbar.manageSchemes")}
                </button>
              )}
            </div>
            {canSelectAgent ? (
              <ThemedSelect
                aria-label={t("terminalToolbar.agent")}
                value={agentId}
                className="min-h-9 w-full"
                onChange={(event) =>
                  update({
                    agent: event.target.value,
                    scheme_id: undefined,
                    fresh_context: undefined,
                  })
                }
                leadingIcon={
                  selectedAgent && (
                    <TerminalShortcutIcon entry={selectedAgent} />
                  )
                }
                optionIcon={(id) => {
                  const option = agents.find(({ agent }) => agent === id);
                  return option && <TerminalShortcutIcon entry={option} />;
                }}
              >
                {!selectedAgent && (
                  <option value={agentId} disabled>
                    {t("terminalToolbar.missingAgent")}
                  </option>
                )}
                {agents.map((option) => (
                  <option key={option.id} value={option.agent}>
                    {label(option)}
                  </option>
                ))}
              </ThemedSelect>
            ) : (
              <div className="flex min-h-9 items-center gap-2 rounded-md border border-border-subtle bg-bg-secondary px-3 text-secondary">
                <TerminalShortcutIcon entry={{ ...entry, icon: "agent" }} />
                {selectedAgent
                  ? label(selectedAgent)
                  : t("terminalToolbar.missingAgent")}
              </div>
            )}
          </div>
          {canSelectScheme && (
            <div className="min-w-0 space-y-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span>{t("terminalToolbar.scheme")}</span>
                {!!agentId && (
                  <button
                    type="button"
                    className="app-button-ghost min-h-7 text-xs text-accent"
                    onClick={manage}
                  >
                    {t("terminalToolbar.manageSchemes")}
                  </button>
                )}
              </div>
              <ThemedSelect
                aria-label={t("terminalToolbar.scheme")}
                value={entry.scheme_id ?? schemes?.default_id ?? ""}
                className="min-h-9 w-full"
                disabled={!schemes}
                onChange={(event) => update({ scheme_id: event.target.value })}
              >
                {entry.scheme_id &&
                  !schemes?.items.some(({ id }) => id === entry.scheme_id) && (
                    <option value={entry.scheme_id} disabled>
                      {t("terminalToolbar.missingScheme", {
                        id: entry.scheme_id,
                      })}
                    </option>
                  )}
                {schemes?.items.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </ThemedSelect>
            </div>
          )}
        </div>
      )}
      {launch && (
        <label className="block overflow-hidden rounded-lg border border-border-subtle bg-bg-secondary text-sm focus-within:border-accent-border">
          <span className="block border-b border-border-subtle px-3 py-1.5 font-medium">
            {bodyLabel}
          </span>
          <textarea
            aria-label={bodyLabel}
            value={text ?? ""}
            maxLength={toolbarTextLimit}
            onChange={(event) =>
              update(
                isCommand
                  ? { command: event.target.value }
                  : {
                      prompt: event.target.value,
                      dedicated_tab: event.target.value.trim()
                        ? entry.dedicated_tab
                        : undefined,
                    },
              )
            }
            placeholder={t(
              isCommand
                ? "terminalToolbar.commandPlaceholder"
                : "terminalToolbar.promptPlaceholder",
            )}
            className={cn(
              "block h-32 min-h-24 w-full resize-y bg-surface px-3 py-2.5 leading-relaxed text-primary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent lg:h-44",
              isCommand && "font-mono",
            )}
          />
        </label>
      )}
      {launch && (
        <details className="group rounded-lg border border-border-subtle bg-bg-secondary">
          <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent">
            {t("terminalToolbar.advanced")}
            <ChevronDown
              size={15}
              aria-hidden="true"
              className="group-open:rotate-180"
            />
          </summary>
          <div className="divide-y divide-border-subtle border-t border-border-subtle">
            {hasScope && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5">
                <span className="min-w-0 flex-[1_1_8rem] text-sm">
                  {t("terminalToolbar.scope")}
                </span>
                <div className="min-w-0 flex-[2_1_16rem]">
                  <ThemedSelect
                    aria-label={t("terminalToolbar.scope")}
                    value={project}
                    className="min-h-9"
                    onChange={(event) =>
                      update({ project_id: event.target.value || undefined })
                    }
                  >
                    <option value="">{t("terminalToolbar.global")}</option>
                    {project && !projects.some(({ id }) => id === project) && (
                      <option value={project} disabled>
                        {t("terminalToolbar.projectMissing")}
                      </option>
                    )}
                    {[...projects]
                      .sort(
                        (left, right) =>
                          Number(right.id === projectId) -
                          Number(left.id === projectId),
                      )
                      .map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                  </ThemedSelect>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-3 py-2.5">
              <span className="min-w-0 flex-[1_1_8rem] py-2 text-sm">
                {t("terminalToolbar.runMode")}
              </span>
              <div className="min-w-0 flex-[2_1_16rem]">
                <ThemedSelect
                  aria-label={t("terminalToolbar.runMode")}
                  value={runMode}
                  className="min-h-9"
                  fitContent
                  onChange={({ target: { value } }) =>
                    update({
                      new_tab:
                        value === "new-tab" ||
                        value === "dedicated" ||
                        undefined,
                      dedicated_tab: value === "dedicated" || undefined,
                      fresh_context: value === "fresh-chat" || undefined,
                    })
                  }
                >
                  <option value="reuse">
                    {t(
                      hasPrompt
                        ? "terminalToolbar.reuseConversation"
                        : "terminalToolbar.useCurrentPane",
                    )}
                  </option>
                  {canStartFresh && (
                    <option value="fresh-chat">
                      {t("terminalToolbar.freshContext")}
                    </option>
                  )}
                  {(canUseDedicated || entry.dedicated_tab) && (
                    <option value="dedicated" disabled={!canUseDedicated}>
                      {t("terminalToolbar.dedicatedTab")}
                    </option>
                  )}
                  <option value="new-tab">{t("terminalToolbar.newTab")}</option>
                </ThemedSelect>
                {runMode === "dedicated" && (
                  <p className="mt-1.5 text-xs leading-relaxed text-secondary">
                    {t("terminalToolbar.dedicatedTabHelp")}
                  </p>
                )}
                {runMode === "fresh-chat" && (
                  <p className="mt-1.5 text-xs leading-relaxed text-secondary">
                    {t("terminalToolbar.freshContextRequirement")}
                  </p>
                )}
              </div>
            </div>
          </div>
        </details>
      )}
    </section>
  );
}
