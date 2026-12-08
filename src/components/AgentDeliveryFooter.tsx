import type { ReactNode } from "react";
import "./AgentDeliveryFooter.css";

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
