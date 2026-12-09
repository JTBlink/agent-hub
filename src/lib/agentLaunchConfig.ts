/** Portable launch data only. Installation, paths and credentials retain their existing owners. */
export interface AgentLaunchDocument {
  schema_version: number;
  default_agent: string;
  /** Legacy input only; new saves use schemes. */
  instructions?: Record<string, string>;
  schemes?: Record<string, AgentLaunchSchemes>;
}
export interface AgentLaunchSnapshot {
  document: AgentLaunchDocument;
  revision: string;
  defaults: Record<string, string>;
}

export interface AgentLaunchScheme {
  id: string;
  name: string;
  instruction: string;
}
export interface AgentLaunchSchemes {
  default_id: string;
  items: AgentLaunchScheme[];
}

/** Derived implicit defaults never create a second stored configuration. */
export function agentLaunchSchemes(
  snapshot: AgentLaunchSnapshot,
  key: string,
  defaultName = "全自动",
): AgentLaunchSchemes {
  return (
    snapshot.document.schemes?.[key] ?? {
      default_id: "default",
      items: [
        {
          id: "default",
          name:
            snapshot.document.instructions?.[key] !== undefined
              ? "默认"
              : defaultName,
          instruction:
            snapshot.document.instructions?.[key] ??
            snapshot.defaults[key] ??
            key,
        },
      ],
    }
  );
}

export function selectedLaunchScheme(
  snapshot: AgentLaunchSnapshot,
  key: string,
  schemeId?: string,
) {
  const schemes = agentLaunchSchemes(snapshot, key);
  return schemes.items.find(
    (item) => item.id === (schemeId || schemes.default_id),
  );
}

/** Consume all legacy entries on a write, preserving unknown Agent preferences. */
export function withAgentLaunchSchemes(
  document: AgentLaunchDocument,
  key: string,
  value: AgentLaunchSchemes,
): AgentLaunchDocument {
  const schemes = Object.fromEntries(
    Object.entries(document.instructions ?? {}).map(([agent, instruction]) => [
      agent,
      {
        default_id: "default",
        items: [{ id: "default", name: "默认", instruction }],
      },
    ]),
  );
  return {
    schema_version: 2,
    default_agent: document.default_agent,
    schemes: { ...schemes, ...document.schemes, [key]: value },
  };
}

export const launchShortcuts: Record<
  string,
  { label: string; flag: string }[]
> = {
  codex: [
    { label: "fullAccess", flag: "--dangerously-bypass-approvals-and-sandbox" },
    {
      label: "skipStartupUpdate",
      flag: "-c check_for_update_on_startup=false",
    },
    { label: "search", flag: "--search" },
    { label: "scrollback", flag: "--no-alt-screen" },
  ],
  claude_code: [
    { label: "fullAccess", flag: "--dangerously-skip-permissions" },
    { label: "continue", flag: "--continue" },
    { label: "verbose", flag: "--verbose" },
  ],
  opencode: [
    { label: "continue", flag: "--continue" },
    { label: "logs", flag: "--print-logs" },
  ],
  hermes: [
    { label: "fullAccess", flag: "--yolo" },
    { label: "continue", flag: "--continue" },
    { label: "tui", flag: "--tui" },
  ],
};

/** Locate complete argv tokens without rewriting quoted values or unrelated spacing. */
function tokens(command: string) {
  const result: { start: number; end: number; raw: string }[] = [];
  let quote = "",
    start = -1,
    escaped = false;
  for (let i = 0; i <= command.length; i++) {
    const c = command[i];
    if (start < 0) {
      if (c === undefined || /\s/.test(c)) continue;
      start = i;
    }
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === undefined || /\s/.test(c)) {
      result.push({ start, end: i, raw: command.slice(start, i) });
      start = -1;
    }
  }
  return quote || escaped ? null : result;
}
function shortcutMatches(
  parsed: NonNullable<ReturnType<typeof tokens>>,
  end: number,
  flag: string,
) {
  const args = parsed.slice(1, end < 0 ? undefined : end);
  const flags = tokens(flag)?.map(({ raw }) => raw) ?? [];
  if (!flags.length) return [];
  return args.flatMap((token, i) =>
    flags.every((part, offset) => args[i + offset]?.raw === part)
      ? [{ start: token.start, end: args[i + flags.length - 1].end }]
      : [],
  );
}
export function shortcutSelected(command: string, flag: string) {
  const parsed = tokens(command);
  if (!parsed) return false;
  const end = parsed.findIndex((token) => token.raw === "--");
  return shortcutMatches(parsed, end, flag).length > 0;
}
export function toggleLaunchShortcut(command: string, flag: string) {
  const parsed = tokens(command);
  if (!parsed) return command; // Never rewrite an unfinished quoted draft.
  const end = parsed.findIndex((token) => token.raw === "--");
  const matches = shortcutMatches(parsed, end, flag);
  if (!matches.length) {
    const index = end < 0 ? command.length : parsed[end].start;
    return `${command.slice(0, index).trimEnd()} ${flag}${end < 0 ? "" : ` ${command.slice(index)}`}`;
  }
  let next = command;
  for (const token of matches.reverse())
    next = next.slice(0, token.start) + next.slice(token.end);
  return next.trim();
}
