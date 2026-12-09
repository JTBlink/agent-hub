import type { ComponentProps, ReactNode } from "react";
import { Send, SquareTerminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { HerdrStartedAgent } from "../integrations/herdr/contracts";
import { formatPosixArgv } from "../lib/shellCommand";
import { cn } from "../utils";
import { HelpTooltip } from "./HelpTooltip";
import "./AgentDeliveryFooter.css";

export function AgentDeliveryCard({ children }: { children: ReactNode }) {
  return <div className="agent-delivery-card">{children}</div>;
}

export function AgentDeliveryInput(
  props: Omit<ComponentProps<"textarea">, "className">,
) {
  return (
    <textarea
      {...props}
      className="block min-h-24 max-h-52 w-full resize-y bg-transparent px-2.5 py-2 text-xs leading-relaxed text-primary outline-none"
    />
  );
}

export function AgentDeliverySend({
  busy,
  disabled,
}: {
  busy: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="submit"
      className="app-button-primary agent-delivery-submit"
      disabled={busy || disabled}
    >
      <Send size={14} aria-hidden="true" />
      {t(busy ? "agentSidebar.sending" : "agentSidebar.send")}
    </button>
  );
}

export function AgentDeliveryOpenTerminal({
  command,
  onOpen,
  className = "mb-1 ml-3 self-start",
  icon = <SquareTerminal size={15} aria-hidden="true" />,
}: {
  command?: HerdrStartedAgent["launch_command"];
  onOpen: () => void;
  className?: string;
  icon?: ReactNode;
}) {
  const { t } = useTranslation();
  const label = t("agentSidebar.openTerminal");
  return (
    <HelpTooltip
      label={label}
      triggerClassName={cn(
        "app-button-ghost h-6 shrink-0 gap-1 px-1.5 py-0 text-xs",
        className,
      )}
      triggerContent={
        <>
          {icon}
          {label}
        </>
      }
      onActivate={onOpen}
    >
      <p className="font-medium">{t("agentSidebar.launchCommand")}</p>
      {command?.argv.length ? (
        <>
          <code className="block whitespace-pre-wrap break-all">
            {formatPosixArgv(command.argv)}
          </code>
          {command.prompt_omitted && (
            <p className="text-muted">
              {t("agentSidebar.launchPromptOmitted")}
            </p>
          )}
        </>
      ) : (
        <p>{t("agentSidebar.launchCommandUnavailable")}</p>
      )}
    </HelpTooltip>
  );
}

export function AgentDeliveryFooter({
  previewLabel,
  preview,
  onPreviewToggle,
  feedback,
  children,
}: {
  previewLabel: string;
  preview: ReactNode;
  onPreviewToggle?: (expanded: boolean) => void;
  feedback?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <details
        className="agent-delivery-preview"
        onToggle={
          onPreviewToggle &&
          ((event) => onPreviewToggle(event.currentTarget.open))
        }
      >
        <summary>{previewLabel}</summary>
        <div
          className="agent-delivery-content"
          role="region"
          aria-label={previewLabel}
          tabIndex={0}
        >
          {preview}
        </div>
      </details>
      {feedback}
      <div className="agent-delivery-toolbar">{children}</div>
    </>
  );
}
