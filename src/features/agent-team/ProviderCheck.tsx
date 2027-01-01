import { useState } from "react";
import { provider } from "./providers";
import { probeProvider } from "./nativeChat";
import type { Profile } from "./model";
import { useText } from "./text";

export function ProviderCheck({ person }: { person: Profile }) {
  const t = useText();
  const [result, set] = useState("");
  const entry = provider(person.tool, !!person.machine);
  if (person.tool === "custom_acp" && !entry.native) return null;
  if (!entry.native || /^Win/.test(navigator.platform))
    return <small>{t("managed")}</small>;
  async function verify() {
    set("loading");
    const value = await probeProvider(person.tool, person.machine);
    set(
      value.status !== "ready"
        ? value.status
        : value.canLoad
          ? "resumeReady"
          : "ready",
    );
  }
  return (
    <div className="at-line">
      <button
        type="button"
        className="at-link"
        disabled={result === "loading"}
        onClick={() => void verify()}
      >
        {t("probe")}
        {entry.acp ? " · ACP" : ""}
      </button>
      {result && (
        <small role="status">
          {t(result === "loading" ? result : "probe_" + result)}
        </small>
      )}
      {person.tool === "custom_acp" && <small>{t("customAcp")}</small>}
    </div>
  );
}
