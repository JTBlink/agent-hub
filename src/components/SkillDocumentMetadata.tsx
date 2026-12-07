import { useTranslation } from "react-i18next";
import type { SkillDocumentField } from "../lib/skillDocument";

export function SkillDocumentMetadata({
  fields,
  rawMetadata,
  collapsible,
}: {
  fields: SkillDocumentField[];
  rawMetadata?: string;
  collapsible?: boolean;
}) {
  const { t } = useTranslation();
  if (fields.length === 0 && !rawMetadata) return null;
  const labels: Record<string, string> = {
    name: t("mySkills.documentMetadata.name"),
    description: t("mySkills.documentMetadata.description"),
    summary: t("mySkills.documentMetadata.summary"),
    version: t("dashboard.version"),
    license: t("mySkills.documentMetadata.license"),
    author: t("mySkills.documentMetadata.author"),
    compatibility: t("mySkills.documentMetadata.compatibility"),
  };
  const title = t("mySkills.documentMetadata.title");
  const values = rawMetadata ? (
    <pre className="whitespace-pre-wrap break-words font-mono text-code text-secondary">
      {rawMetadata}
    </pre>
  ) : (
    <dl className="grid gap-3 sm:grid-cols-2">
      {fields.map(({ key, value }) => {
        const labelKey = key.replace(/^metadata\./, "");
        return (
          <div
            key={key}
            className={`min-w-0 ${["summary", "description"].includes(labelKey) || value.includes("\n") ? "sm:col-span-2" : ""}`}
          >
            <dt className="text-xs text-muted" title={key}>
              {Object.hasOwn(labels, labelKey) ? labels[labelKey] : key}
            </dt>
            <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm text-secondary">
              {value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
  if (collapsible) {
    return (
      <details
        aria-label={title}
        className="mb-5 rounded-md border border-border-subtle bg-bg-secondary/60"
      >
        <summary className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {title}
        </summary>
        <div className="border-t border-border-subtle p-3">{values}</div>
      </details>
    );
  }
  return (
    <section
      aria-label={title}
      className="mb-5 rounded-xl border border-border-subtle bg-surface/70 p-4"
    >
      <h3 className="mb-3 text-sm font-medium text-primary">{title}</h3>
      {values}
    </section>
  );
}
