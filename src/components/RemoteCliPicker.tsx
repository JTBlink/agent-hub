import { useTranslation } from "react-i18next";

export interface RemoteCli {
  product_id: string;
  data_id: string;
  version: string;
  executable: string;
  binding: string;
  automatic: boolean;
  protocol: string | null;
  operations: string[];
  reason: "differentData" | "incompatible" | null;
}
export interface RemoteRegistry {
  scope: string;
  providers: RemoteCli[];
  invalid: number;
  override_root: boolean;
}

export function RemoteCliPicker({
  registry,
  selected,
  pinned,
  busy,
  choose,
  legacy,
}: {
  registry: RemoteRegistry;
  selected?: RemoteCli;
  pinned: boolean;
  busy: boolean;
  choose: (binding: string) => void;
  legacy: boolean;
}) {
  const { t } = useTranslation();
  const hasCompatible = registry.providers.some((p) => !p.reason);
  const status = selected
    ? selected.operations.some((op) => ["run", "pause", "resume"].includes(op))
      ? "selected"
      : "readOnly"
    : pinned
      ? "changed"
      : legacy
        ? "legacy"
        : hasCompatible
          ? "choose"
          : registry.providers.length
            ? "incompatible"
            : "missing";
  return (
    <div className="flex flex-col gap-2 text-xs text-secondary">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          {t("automation.cli." + status)}{" "}
          {selected &&
            `${selected.product_id} · ${selected.version} · v${selected.protocol}`}
        </span>
        {pinned && (
          <button
            className="app-button-secondary"
            disabled={busy}
            onClick={() => choose("")}
          >
            {t("automation.cli.reset")}
          </button>
        )}
      </div>
      {registry.invalid > 0 && (
        <span className="text-warning">
          {t("automation.cli.invalid", { count: registry.invalid })}
        </span>
      )}
      {registry.providers.length > 0 && (
        <details open={!selected}>
          <summary className="cursor-pointer">
            {t("automation.cli.details")}
          </summary>
          {registry.providers.map((p) => (
            <div key={p.binding} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1 break-all">
                <div>
                  {p.product_id} · {p.version} ·{" "}
                  {t("automation.cli.data", { id: p.data_id })} ·{" "}
                  {p.reason
                    ? t("automation.cli." + p.reason)
                    : p.operations
                        .map((op) => t("automation.cli." + op))
                        .join(" / ")}
                </div>
                <div className="text-muted">{p.executable}</div>
              </div>
              {!p.reason && (!pinned || selected?.binding !== p.binding) && (
                <button
                  className="app-button-secondary"
                  disabled={busy}
                  onClick={() => choose(p.binding)}
                >
                  {t("automation.cli.pin")}
                </button>
              )}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
