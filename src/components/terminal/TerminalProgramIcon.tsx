import programs from "./icons/programs.json";

interface ProgramIcon {
  name: string;
  aliases?: readonly string[];
}

const assets = import.meta.glob<string>("./icons/*.svg", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});
const programIcons = new Map(
  Object.entries<ProgramIcon>(programs).map(([key, program]) => [
    key,
    { ...program, src: assets[`./icons/${key}.svg`] },
  ]),
);
for (const icon of [...programIcons.values()]) {
  for (const alias of icon.aliases ?? []) {
    if (!programIcons.has(alias)) programIcons.set(alias, icon);
  }
}

export function TerminalProgramIcon({ program }: { program: string }) {
  const command = program.toLowerCase().replace(/\.exe$/, "");
  const icon = programIcons.get(command);
  const src = icon?.src ?? assets["./icons/program.svg"];
  return (
    <span
      className="size-3.5 shrink-0 bg-current"
      style={{ mask: `url(${src}) center / contain no-repeat` }}
      title={icon?.name ?? program}
      aria-hidden
    />
  );
}
