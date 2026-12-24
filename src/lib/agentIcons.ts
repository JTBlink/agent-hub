// Bundle local icons with the module so desktop routes and deployments do not
// depend on a separate origin-root /agent-icons request.
const BUNDLED_AGENT_ICONS = import.meta.glob<string>(
  "../../public/agent-icons/*.{svg,png}",
  { eager: true, query: "?url&inline", import: "default" },
);

const AGENT_ICON_FILES: Record<string, string> = {
  adal: "adal.png",
  amp: "amp.svg",
  antigravity: "antigravity.png",
  augment: "augment.svg",
  autoclaw: "autoclaw.png",
  bob: "bob.png",
  claude_code: "claude_code.svg",
  cline: "cline.png",
  codebuddy: "codebuddy.svg",
  codex: "codex.svg",
  command_code: "command_code.svg",
  continue: "continue.png",
  cortex: "cortex.png",
  crush: "crush.png",
  cursor: "cursor.png",
  deepagents: "deepagents.png",
  deepseek_harness: "deepseek_harness.svg",
  droid: "droid.svg",
  easyclaw: "easyclaw.png",
  firebender: "firebender.svg",
  gemini_cli: "gemini_cli.svg",
  github_copilot: "github_copilot.png",
  gitlab_duo: "gitlab_duo.svg",
  goose: "goose.png",
  grok: "grok.svg",
  hermes: "hermes.png",
  iflow: "iflow.png",
  junie: "junie.png",
  kilo_code: "kilo_code.svg",
  kimi: "kimi.svg",
  kiro: "kiro.svg",
  kode: "kode.png",
  mcpjam: "mcpjam.png",
  mistral_vibe: "mistral_vibe.svg",
  mux: "mux.png",
  neovate: "neovate.png",
  openclaw: "openclaw.svg",
  omp_agent: "oh_my_pi.svg",
  opencode: "opencode.png",
  openhands: "openhands.png",
  pi: "pi.svg",
  pochi: "pochi.png",
  qclaw: "qclaw.png",
  qoder: "qoder.svg",
  qwen_code: "qwen_code.png",
  replit: "replit.png",
  roo_code: "roo_code.svg",
  trae: "trae.svg",
  trae_cn: "trae_cn.svg",
  warp: "warp.svg",
  windsurf: "windsurf.svg",
  workbuddy: "workbuddy.png",
  zencoder: "zencoder.png",
  zcode: "zcode.svg",
};

// Monochrome line-art icons that render black (no fill / `currentColor`) and
// therefore vanish on dark backgrounds. They carry no light variant, so we
// invert them under the app's dark theme (#279 Codex, #304 ChatGPT which maps
// to the same OpenAI mark). Icons that already self-adapt via an internal
// `prefers-color-scheme` rule (e.g. augment.svg) must NOT be listed here, or
// they would double-invert.
const DARK_INVERT_ICON_KEYS = new Set<string>(["codex", "roo_code"]);

// Names other than the settings key that identify the same Agent: Herdr kinds,
// application catalog ids and executable names (see `commands` in
// tool_detection.rs).
// Names that only swap `-` for `_`, such as `claude-code`, need no entry.
const AGENT_ICON_ALIASES: Record<string, string> = {
  agy: "antigravity",
  claude: "claude_code",
  claude_teams: "claude_code",
  cn: "continue",
  copilot: "github_copilot",
  "cursor-agent": "cursor",
  "cursor-cli": "cursor",
  gemini: "gemini_cli",
  kilo: "kilo_code",
  "kiro-cli": "kiro",
  omp: "omp_agent",
  qodercli: "qoder",
  qwen: "qwen_code",
  vibe: "mistral_vibe",
};

export const AGENT_ICON_KEYS = Object.keys(AGENT_ICON_FILES);

/** Every caller may pass the Agent name it has; the icon is resolved here. */
export function resolveAgentIconKey(agent: string): string {
  if (AGENT_ICON_FILES[agent]) return agent;
  return AGENT_ICON_ALIASES[agent] ?? agent.replaceAll("-", "_");
}

export function getAgentIconSrc(agent: string): string | null {
  const file = AGENT_ICON_FILES[resolveAgentIconKey(agent)];
  return file
    ? (BUNDLED_AGENT_ICONS[`../../public/agent-icons/${file}`] ?? null)
    : null;
}

export function agentIconNeedsDarkInvert(agent: string): boolean {
  return DARK_INVERT_ICON_KEYS.has(resolveAgentIconKey(agent));
}

export function hasAgentIcon(agent: string): boolean {
  return Boolean(AGENT_ICON_FILES[resolveAgentIconKey(agent)]);
}
