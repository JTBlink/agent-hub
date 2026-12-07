import { Tag } from "./Tag";
import { isLocalSkillSource } from "../lib/skillUpdatePresentation";
import { useState, type ReactNode } from "react";
import {
  Folder,
  ChevronDown,
  ChevronUp,
  Github,
  HardDrive,
  Globe,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../utils";
import {
  type ManagedSkill,
  type SkillGroup,
  type SkillToolToggle,
  type ToolInfo,
} from "../lib/tauri";
import { SkillContentPanel } from "./SkillContentPanel";
import { DetailSheet } from "./DetailSheet";
import { AgentToggleInline, type AgentToggleItem } from "./AgentToggleSection";
import { SyncDots } from "./SyncDots";
import { SkillDirectoryActions } from "./SkillDirectoryActions";
import { CopyPathButton } from "./CopyPathButton";
import { getSkillGroupIconOption } from "../lib/skillGroupIcons";
import { getSkillGroupDisplayName } from "../lib/skillGroupDisplay";
import { useSkillContent } from "../hooks/useSkillContent";
import "./SkillDetailPanel.css";

interface Props {
  skill: ManagedSkill | null;
  sourceInfo?: (sourceMissing: boolean) => ReactNode;
  onClose: () => void;
  tools?: ToolInfo[];
  skillGroups?: SkillGroup[];
  toolToggles?: SkillToolToggle[] | null;
  togglingTool?: string | null;
  onToggleTool?: (tool: string, enabled: boolean) => void;
  onToggleTarget?: (tool: string, enabled: boolean) => void;
  pendingTargetKey?: string | null;
  onRefreshSourceStatus?: () => Promise<unknown>;
}

export function SkillDetailPanel({
  skill,
  onClose,
  tools,
  skillGroups,
  toolToggles,
  togglingTool,
  onToggleTool,
  onToggleTarget,
  pendingTargetKey,
  onRefreshSourceStatus,
  sourceInfo,
}: Props) {
  if (!skill) return null;

  return (
    <SkillDetailPanelContent
      key={skill.id}
      skill={skill}
      sourceInfo={sourceInfo}
      onClose={onClose}
      tools={tools}
      skillGroups={skillGroups}
      toolToggles={toolToggles}
      togglingTool={togglingTool}
      onToggleTool={onToggleTool}
      onToggleTarget={onToggleTarget}
      pendingTargetKey={pendingTargetKey}
      onRefreshSourceStatus={onRefreshSourceStatus}
    />
  );
}

function SkillDetailPanelContent({
  skill,
  onClose,
  tools,
  skillGroups,
  toolToggles,
  togglingTool,
  onToggleTool,
  onToggleTarget,
  pendingTargetKey,
  onRefreshSourceStatus,
  sourceInfo,
}: {
  skill: ManagedSkill;
  sourceInfo?: (sourceMissing: boolean) => ReactNode;
  onClose: () => void;
  tools?: ToolInfo[];
  skillGroups?: SkillGroup[];
  toolToggles?: SkillToolToggle[] | null;
  togglingTool?: string | null;
  onToggleTool?: (tool: string, enabled: boolean) => void;
  onToggleTarget?: (tool: string, enabled: boolean) => void;
  pendingTargetKey?: string | null;
  onRefreshSourceStatus?: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const content = useSkillContent(skill);
  const [isMetadataExpanded, setIsMetadataExpanded] = useState(false);

  const sourceIcon = (type: string) => {
    switch (type) {
      case "git":
      case "skillssh":
        return <Github className="h-3.5 w-3.5" />;
      case "local":
      case "import":
        return <HardDrive className="h-3.5 w-3.5" />;
      default:
        return <Globe className="h-3.5 w-3.5" />;
    }
  };

  const sourceTypeLabel = (type: string) =>
    type === "skillssh" ? "skills.sh" : type;

  const metadataItems = [
    {
      label: t("mySkills.sourceType"),
      value: sourceTypeLabel(skill.source_type),
    },
    {
      label: t(
        isLocalSkillSource(skill)
          ? "mySkills.importProvenance.title"
          : "mySkills.sourceRef",
      ),
      value: skill.source_ref,
    },
    { label: t("mySkills.sourceResolved"), value: skill.source_ref_resolved },
    { label: t("mySkills.sourceBranch"), value: skill.source_branch },
    { label: t("mySkills.sourceSubpath"), value: skill.source_subpath },
    { label: t("mySkills.sourceRevision"), value: skill.source_revision },
  ].filter((item) => Boolean(item.value));

  const belongsToGroups = (skillGroups ?? []).filter((g) =>
    skill.skill_group_ids.includes(g.id),
  );

  const toggleItems: AgentToggleItem[] = (toolToggles ?? []).map((toggle) => ({
    key: toggle.tool,
    displayName: toggle.display_name,
    enabled: toggle.enabled,
    isAvailable: toggle.installed && toggle.globally_enabled,
    disabled: !toggle.installed || !toggle.globally_enabled,
    badgeLabel: !toggle.installed
      ? t("mySkills.agentToggleNotInstalled")
      : !toggle.globally_enabled
        ? t("mySkills.agentToggleDisabledGlobally")
        : null,
  }));

  const meta = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
      {skill.version?.trim() && (
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-subtle bg-surface-hover px-2 py-0.5 text-xs text-secondary">
          {t("dashboard.version")}
          <span className="break-all font-mono">{skill.version}</span>
        </span>
      )}
      {toolToggles && onToggleTool ? (
        <AgentToggleInline
          items={toggleItems}
          togglingKey={togglingTool}
          onToggle={onToggleTool}
        />
      ) : tools ? (
        <SyncDots
          skill={skill}
          tools={tools}
          size="sm"
          includeOrphan
          onToggle={onToggleTarget}
          pendingKey={pendingTargetKey}
        />
      ) : null}
      {skill.tags.length > 0 && (
        <>
          {tools && <span className="mx-0.5 h-3 w-px bg-border-subtle" />}
          {skill.tags.map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
        </>
      )}
      {belongsToGroups.length > 0 && (
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          <span className="text-xs text-faint">{t("sidebar.skillGroups")}</span>
          {belongsToGroups.map((group) => {
            const opt = getSkillGroupIconOption(group);
            const Icon = opt.icon;
            return (
              <span
                key={group.id}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                  opt.activeClass,
                  opt.colorClass,
                )}
              >
                <Icon className="h-3 w-3" />
                {getSkillGroupDisplayName(group.name, t)}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );

  const sourceMetadata = metadataItems.length > 0 && (
    <div className="rounded-lg border border-border-subtle bg-surface/70">
      <button
        type="button"
        onClick={() => setIsMetadataExpanded((prev) => !prev)}
        aria-expanded={isMetadataExpanded}
        aria-controls="skill-source-metadata"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border-subtle bg-bg-secondary px-2 py-1 text-xs text-muted">
            {sourceIcon(skill.source_type)}
            {sourceTypeLabel(skill.source_type)}
          </span>
          <span className="truncate text-sm font-medium text-secondary">
            {t("mySkills.sourceType")}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
          <span>
            {isMetadataExpanded
              ? t("mySkills.collapseAgentToggles")
              : t("mySkills.expandAgentToggles")}
          </span>
          {isMetadataExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </span>
      </button>
      {isMetadataExpanded && (
        <div
          id="skill-source-metadata"
          className="border-t border-border-subtle px-4 py-3"
        >
          <div className="grid gap-2">
            {metadataItems.map((item) => (
              <div key={item.label} className="min-w-0">
                <div className="text-xs font-medium uppercase tracking-[0.08em] text-faint">
                  {item.label}
                </div>
                <div
                  className="mt-0.5 break-all font-mono text-xs text-secondary"
                  title={item.value ?? undefined}
                >
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <DetailSheet open={true} title={skill.name} meta={meta} onClose={onClose}>
      <div className="[container-name:skill-detail] [container-type:inline-size]">
        <div className="skill-detail-layout grid items-start gap-5">
          <SkillContentPanel
            skill={skill}
            content={content}
            onRefreshSourceStatus={onRefreshSourceStatus}
          />
          <aside className="min-w-0 space-y-3">
            <div className="space-y-3 rounded-lg border border-border-subtle bg-surface/70 p-3">
              {skill.description && (
                <div>
                  <h3 className="mb-1 text-xs font-medium text-primary">
                    {t("mySkills.documentMetadata.description")}
                  </h3>
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-secondary">
                    {skill.description}
                  </p>
                </div>
              )}
              <div>
                <h3 className="mb-1 text-xs font-medium text-primary">
                  {t("settings.skillsDirectory")}
                </h3>
                <div className="mb-2 flex min-w-0 items-start gap-2 text-xs text-muted">
                  <Folder
                    aria-hidden="true"
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  />
                  <span className="min-w-0 flex-1 break-all font-mono">
                    {skill.central_path}
                  </span>
                  <CopyPathButton path={skill.central_path} />
                </div>
                <SkillDirectoryActions path={skill.central_path} />
              </div>
            </div>
            {sourceInfo?.(content.sourceMissing)}
            {sourceMetadata}
          </aside>
        </div>
      </div>
    </DetailSheet>
  );
}
