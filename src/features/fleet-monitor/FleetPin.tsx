import { Pin } from "lucide-react";
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { FleetPins } from "./useFleetPins";

export function FleetPin({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation();
  const pins = useContext(FleetPins);
  if (!pins?.toggle) return null;
  const pinned = pins.ids?.has(id) ?? false;
  const label = t(pinned ? "herdr.unpinAgent" : "herdr.pinAgent");
  return (
    <button
      type="button"
      className="app-button-ghost shrink-0"
      title={label}
      aria-label={`${label} · ${name}`}
      aria-pressed={pinned}
      aria-busy={pins.loading || pins.pending === id}
      aria-disabled={pins.loading || !!pins.pending}
      onClick={() => void pins.toggle?.(id)}
    >
      <Pin
        size={15}
        aria-hidden="true"
        fill={pinned ? "currentColor" : "none"}
      />
    </button>
  );
}
