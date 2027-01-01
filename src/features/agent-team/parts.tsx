import { provider } from "./providers";
import { ArrowLeft, Bot, MessagesSquare, Users } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ThemedSelect } from "../../components/ThemedSelect";
import { useText } from "./text";
import type { ProjectRef, Profile } from "./model";

export function Page({
  title,
  back,
  action,
  children,
}: {
  title: string;
  back?: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  const t = useText(),
    header = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    header.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="at-page">
      <header className="at-bar">
        {back && (
          <button
            type="button"
            className="app-button-ghost"
            onClick={back}
            title={t("back")}
            aria-label={t("back")}
          >
            <ArrowLeft size={16} />
            {t("back")}
          </button>
        )}
        <h1 ref={header} tabIndex={-1} className="at-fill">
          {title}
        </h1>
        {action}
      </header>
      <div className="at-scroll">
        <div className="at-body">{children}</div>
      </div>
    </section>
  );
}
export function Face({ kind = "agent" }: { kind?: "agent" | "team" | "room" }) {
  const Icon = kind === "team" ? Users : kind === "room" ? MessagesSquare : Bot;
  return (
    <span aria-hidden className={"at-face " + kind}>
      <Icon size={18} />
    </span>
  );
}
export function Check({
  value,
  onChange,
  children,
  disabled,
}: {
  value: boolean;
  onChange: (b: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="at-check">
      <input
        type="checkbox"
        checked={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  );
}
export function Pick({
  value,
  label,
  options,
  onChange,
  disabled,
}: {
  value: string;
  label: string;
  options: [string, string][];
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="at-field">
      <span>{label}</span>
      <ThemedSelect
        className="app-input w-full"
        disabled={disabled}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([id, name]) => (
          <option value={id} key={id}>
            {name}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
}
export function ProjectPick({
  projects,
  value,
  choose,
}: {
  projects: ProjectRef[];
  value: string;
  choose: (id: string) => void;
}) {
  const t = useText();
  return (
    <Pick
      value={value}
      label={t("project")}
      onChange={choose}
      options={[
        ["", t("chooseProject")],
        ...projects.map((p): [string, string] => [
          p.id,
          p.path ? p.name + " · " + p.path : p.name,
        ]),
      ]}
    />
  );
}
export function MemberLine({
  person,
  children,
}: {
  person: Profile;
  children?: ReactNode;
}) {
  const t = useText();
  return (
    <>
      <Face />
      <span className="at-fill">
        <strong>{person.name}</strong>
        <small>
          {person.machine?.name ?? t("local")} · {provider(person.tool).label}
        </small>
      </span>
      {children}
    </>
  );
}

export function AssignmentFields({
  team,
  executor,
  review,
  onChange,
}: {
  team: Profile[];
  executor: string;
  review: string;
  onChange: (agent: string, reviewer: string) => void;
}) {
  const t = useText();
  return (
    <div className="at-pair">
      <Pick
        label={t("executor")}
        value={executor}
        options={team.map((m) => [m.id, m.name])}
        onChange={(v) => {
          onChange(v, "");
        }}
      />
      <Pick
        label={t("reviewer")}
        value={review}
        options={[
          ["", t("none")],
          ...team
            .filter((p) => p.id !== executor)
            .map((m): [string, string] => [m.id, m.name]),
        ]}
        onChange={(v) => {
          onChange(executor, v);
        }}
      />
    </div>
  );
}
