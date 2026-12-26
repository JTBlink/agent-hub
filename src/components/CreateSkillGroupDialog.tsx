import { useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../lib/error";
import { cn } from "../utils";
import { SKILL_GROUP_ICON_OPTIONS } from "../lib/skillGroupIcons";

interface Props {
  open: boolean;
  onClose: () => void;
  onCreate: (
    name: string,
    description?: string,
    icon?: string,
  ) => Promise<void>;
}

export function CreateSkillGroupDialog({ open, onClose, onCreate }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState(SKILL_GROUP_ICON_OPTIONS[0].key);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const dismiss = () => {
    setError("");
    onClose();
  };

  const handleCreate = async () => {
    if (loading || !name.trim()) return;
    setError("");
    setLoading(true);
    try {
      await onCreate(name.trim(), description.trim() || undefined, icon);
      setName("");
      setDescription("");
      setIcon(SKILL_GROUP_ICON_OPTIONS[0].key);
      onClose();
    } catch (cause) {
      const message = getErrorMessage(cause, t("common.error"));
      setError(
        message === "skills repository is busy: create skill group"
          ? t("skillGroup.createBusy")
          : message,
      );
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    "w-full bg-background border border-border-subtle rounded-lg px-3 py-2 text-sm text-secondary focus:outline-none focus:border-border transition-all placeholder-faint";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={dismiss}
      />
      <div className="relative bg-surface border border-border rounded-xl w-full max-w-[400px] p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-primary">
            {t("skillGroup.create")}
          </h2>
          <button
            onClick={dismiss}
            aria-label={t("common.close")}
            className="text-muted hover:text-secondary p-1 rounded transition-colors outline-none"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <fieldset disabled={loading} className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-tertiary mb-1">
              {t("skillGroup.name")}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("skillGroup.namePlaceholder")}
              className={inputClass}
              autoFocus
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.nativeEvent.isComposing &&
                  !e.repeat
                ) {
                  void handleCreate();
                }
              }}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-tertiary mb-1">
              {t("skillGroup.description")}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("skillGroup.descPlaceholder")}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-tertiary mb-1.5">
              {t("skillGroup.icon")}
            </label>
            <div className="grid max-h-[220px] grid-cols-[repeat(auto-fill,minmax(36px,1fr))] gap-1.5 overflow-y-auto pr-1">
              {SKILL_GROUP_ICON_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = option.key === icon;
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setIcon(option.key)}
                    className={cn(
                      "flex h-9 items-center justify-center rounded-lg border bg-background transition-all outline-none",
                      selected
                        ? `${option.activeClass} ${option.colorClass}`
                        : "border-border-subtle text-muted hover:border-border hover:text-secondary",
                    )}
                    title={option.label}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                );
              })}
            </div>
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3 break-words text-sm text-danger">
            {error}
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2 pt-1">
          <button
            onClick={dismiss}
            className="px-3 py-1.5 rounded-lg text-sm font-medium text-tertiary hover:text-secondary hover:bg-surface-hover transition-colors outline-none"
          >
            {loading ? t("common.close") : t("common.cancel")}
          </button>
          <button
            onClick={handleCreate}
            disabled={!name.trim() || loading}
            className="px-3 py-1.5 rounded-lg bg-accent-dark hover:bg-accent text-white text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-accent-border outline-none"
          >
            {loading ? t("skillGroup.creating") : t("common.create")}
          </button>
        </div>
      </div>
    </div>
  );
}
