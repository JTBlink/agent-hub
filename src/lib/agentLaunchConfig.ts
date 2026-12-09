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

type LaunchWord = { start: number; end: number; value: string };

/** Read argv values while retaining source spans for edits. */
function tokens(command: string) {
  const words: LaunchWord[] = [];
  let quote = "",
    start = -1,
    value = "",
    escaped = false;
  for (let i = 0; i <= command.length; i++) {
    const c = command[i];
    if (start < 0) {
      if (c === undefined || " \t\n".includes(c)) continue;
      if (c === "#") return { words, end: i };
      start = i;
    }
    if (escaped) {
      if (c === undefined) return null;
      if (c !== "\n") {
        // In double quotes, the shell preserves backslashes before ordinary text.
        if (quote && !'$`"\\'.includes(c)) value += "\\";
        value += c;
      }
      escaped = false;
      continue;
    }
    if (c === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (c === quote) quote = "";
      else if (c !== undefined) value += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === undefined || " \t\n".includes(c)) {
      words.push({ start, end: i, value });
      start = -1;
      value = "";
    } else {
      value += c;
    }
  }
  return quote ? null : { words, end: command.length };
}

function launchOptions(command: string) {
  const parsed = tokens(command);
  if (!parsed) return null;
  const [program, ...args] = parsed.words;
  const separator = args.findIndex((token) => token.value === "--");
  const options = separator < 0 ? args : args.slice(0, separator);
  return {
    options,
    insertAfter: options.at(-1)?.end ?? program?.end ?? 0,
    suffixStart: args[separator]?.start ?? parsed.end,
  };
}

function shortcutMatches(args: LaunchWord[], flag: string) {
  const flags = tokens(flag)?.words.map(({ value }) => value) ?? [];
  if (!flags.length) return [];
  return args.flatMap((token, i) =>
    flags.every((part, offset) => args[i + offset]?.value === part)
      ? [{ start: token.start, end: args[i + flags.length - 1].end }]
      : [],
  );
}
export function shortcutSelected(command: string, flag: string) {
  const parsed = launchOptions(command);
  return !!parsed && shortcutMatches(parsed.options, flag).length > 0;
}
export function toggleLaunchShortcut(command: string, flag: string) {
  const parsed = launchOptions(command);
  if (!parsed) return command; // Never rewrite an unfinished quoted draft.
  const { options, insertAfter, suffixStart } = parsed;
  const matches = shortcutMatches(options, flag);
  const suffix = command.slice(suffixStart);
  if (!matches.length) {
    return `${command.slice(0, insertAfter)} ${flag}${suffix ? ` ${suffix}` : ""}`;
  }
  let next = command;
  for (const token of matches.reverse())
    next = next.slice(0, token.start) + next.slice(token.end);
  return suffix ? next : next.slice(0, tokens(next)?.words.at(-1)?.end);
}
