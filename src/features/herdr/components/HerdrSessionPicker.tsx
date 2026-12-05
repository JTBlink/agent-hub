import { useTranslation } from "react-i18next";
import type { HerdrSessionInfo } from "../lib/herdrControlApi";
import { ThemedSelect } from "../../../components/ThemedSelect";

export function HerdrSessionPicker({
  session,
  inventory,
  disabled,
  onChange,
}: {
  session: string;
  inventory: { installed: boolean; sessions: HerdrSessionInfo[] } | null;
  disabled: boolean;
  onChange: (session: string) => void;
}) {
  const { t } = useTranslation();
  const items = inventory?.sessions ?? [];
  const label = (item: HerdrSessionInfo) => {
    const source =
      item.backend === "core"
        ? "HC · "
        : item.backend === "tui"
          ? "TUI · "
          : "";
    return `${source}${item.label ?? item.name}${item.running ? "" : ` · ${t("herdr.stopped")}`}`;
  };
  const selected = items.find((item) => item.name === session);
  return (
    <div className="min-w-0 max-w-[52%]">
      <ThemedSelect
        fitContent
        singleLineOptions
        className="h-7 w-max max-w-full gap-1.5 rounded border-transparent bg-transparent px-1.5 py-0 text-xs hover:text-primary"
        aria-label={t("herdr.session")}
        title={selected ? label(selected) : session}
        value={session}
        disabled={disabled || !inventory?.installed}
        onChange={(event) => onChange(event.target.value)}
      >
        {!selected && <option value={session}>{session}</option>}
        {items.map((item) => (
          <option key={item.name} value={item.name} title={label(item)}>
            {label(item)}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
}
