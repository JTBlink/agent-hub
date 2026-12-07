import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../../components/ThemedSelect";
import type { Application } from "./api";

export function CatalogEditor({
  catalog,
  disabled,
  save,
}: {
  catalog: Application[];
  disabled: boolean;
  save: (draft: string | null) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [appId, setAppId] = useState(catalog[0]?.id ?? "");
  const [system, setSystem] = useState("");
  const [draftUrl, setDraftUrl] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const app = catalog.find((item) => item.id === appId) ?? catalog[0];
  const systems = Object.keys(app?.recipes ?? {});
  const selectedSystem = systems.includes(system) ? system : (systems[0] ?? "");
  const recipe = app?.recipes[selectedSystem];
  const original = recipe?.download_url ?? "";
  const value = draftUrl ?? original;
  const hasChanges = value.trim() !== original;

  function resetDraft() {
    setDraftUrl(undefined);
    setSaved(false);
  }

  async function submit() {
    if (!app || !recipe || !hasChanges) return;
    const next = catalog.map((item) =>
      item.id === app.id
        ? {
            ...item,
            recipes: {
              ...item.recipes,
              [selectedSystem]: {
                ...recipe,
                download_url: value.trim() || undefined,
              },
            },
          }
        : item,
    );
    setSaving(true);
    if (await save(JSON.stringify(next))) {
      setDraftUrl(undefined);
      setSaved(true);
    }
    setSaving(false);
  }

  return (
    <form
      className="app-panel max-w-2xl space-y-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-sm text-muted">{t("applications.catalogHelp")}</p>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-xs text-secondary">
          {t("applications.catalogApplication")}
          <ThemedSelect
            aria-label={t("applications.catalogApplication")}
            disabled={saving}
            value={app?.id ?? ""}
            onChange={(event) => {
              setAppId(event.target.value);
              setSystem("");
              resetDraft();
            }}
          >
            {catalog.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </ThemedSelect>
        </label>
        <label className="grid gap-1 text-xs text-secondary">
          {t("applications.catalogSystem")}
          <ThemedSelect
            aria-label={t("applications.catalogSystem")}
            disabled={saving || !systems.length}
            value={selectedSystem}
            onChange={(event) => {
              setSystem(event.target.value);
              resetDraft();
            }}
          >
            {systems.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </ThemedSelect>
        </label>
      </div>
      {recipe ? (
        <label className="grid gap-1 text-xs text-secondary">
          {t("applications.downloadUrl")}
          <input
            type="url"
            className="app-input w-full font-mono"
            value={value}
            disabled={saving}
            placeholder="https://"
            onChange={(event) => {
              setDraftUrl(event.target.value);
              setSaved(false);
            }}
          />
        </label>
      ) : (
        <p className="text-sm text-muted">{t("applications.noRecipe")}</p>
      )}
      <div className="flex items-center justify-end gap-2">
        {saved && (
          <span className="text-xs text-success" role="status">
            {t("applications.saved")}
          </span>
        )}
        <button
          type="submit"
          className="app-button-primary"
          disabled={disabled || saving || !hasChanges}
        >
          {t("applications.save")}
        </button>
      </div>
    </form>
  );
}
