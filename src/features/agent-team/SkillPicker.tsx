import { provider } from "./providers";
import { useState } from "react";
import { useAgentSidebarSkills } from "../../hooks/useAgentSidebarSkills";
import { useText } from "./text";
import { Check, Pick } from "./parts";
import type { Profile, ProjectRef } from "./model";

export function SkillPicker({
  draft,
  projects,
  value,
  onChange,
}: {
  draft: Profile;
  projects: ProjectRef[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [active, open] = useState(false);
  const [project, select] = useState("");
  const t = useText();
  const linked = projects.filter((p) =>
    draft.links.some((l) => l.projectId === p.id),
  );
  const selected = linked.find((p) => p.id === project);
  const { skills, loading, failed } = useAgentSidebarSkills(
    active ? 1 : undefined,
    provider(draft.tool).skillKey,
    selected?.id,
    selected?.path,
  );
  const existing = value
    .split(/[、,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const names = Array.from(new Set(skills.map((skill) => skill.name)));
  return (
    <div className="at-stack">
      <button
        type="button"
        className="at-link"
        aria-expanded={active}
        onClick={() => open(!active)}
      >
        {active ? t("collapse") : t("useSkill")}
      </button>
      {active && (
        <>
          <Pick
            value={selected?.id ?? ""}
            onChange={select}
            label={t("skillSource")}
            options={[
              ["", t("global")],
              ...linked.map((p): [string, string] => [p.id, p.name]),
            ]}
          />
          <div className="at-list at-projects">
            {names.map((name) => (
              <Check
                key={name}
                value={existing.includes(name)}
                onChange={(on) =>
                  onChange(
                    (on
                      ? [...existing, name]
                      : existing.filter((v) => v !== name)
                    ).join(", "),
                  )
                }
              >
                {name}
              </Check>
            ))}
          </div>
          {loading ? (
            <small>{t("loading")}</small>
          ) : failed ? (
            <small>{t("failed")}</small>
          ) : (
            !names.length && <small>{t("empty")}</small>
          )}
        </>
      )}
    </div>
  );
}
