import type { HerdrAgent, HerdrTarget } from "@app/herdr";
import type { DevelopmentTerminal } from "../../lib/developmentPreview";
import type { CorePaneAppearance } from "../../lib/terminalLayout";
import type { ViewerTurn } from "../../hooks/useViewedTurn";
import type * as api from "../../lib/tauri";
import type { CardMenuAction } from "../CardActionMenu";

export interface PaneControl {
  sessionId: string;
  cwd: string;
  focus: () => void;
  inputRevision: () => number;
  ownsFocus: (target: EventTarget | null) => boolean;
  tryQuickLaunch?: (
    launch: api.TerminalQuickLaunch,
    projectId: string | undefined,
  ) => Promise<boolean>;
  clear?: () => void;
  read?: () => string;
  paste?: () => void;
  pasteImage?: () => boolean;
  pasteText?: (text: string) => void;
  herdrTarget?: HerdrTarget;
  coreTerminal?: api.TerminalSession["core_terminal"];
  closeOwnedCore?: () => Promise<void>;
}
export interface TerminalPaneProps {
  appearance?: CorePaneAppearance;
  remoteTurn?: ViewerTurn;
  paneLaunch?: import("../../lib/terminalLayout").PaneLaunch;
  trace?: import("../../lib/terminalLayout").TerminalTrace;
  projectId: string;
  createSession?: (
    size: api.TerminalSize,
    onEvent: (event: api.TerminalEvent) => void,
  ) => Promise<api.TerminalSession>;
  onExit?: (code: number) => void;
  onStartError?: () => void;
  /** Visible text with terminal soft wraps joined into logical lines. */
  onScreen?: (text: string) => void;
  worktreePath?: string;
  agent?: HerdrAgent;
  nativeAgent?: boolean;
  agentCoreSession?: string;
  launchSchemeId?: string;
  quickLaunch?: api.TerminalQuickLaunch;
  scriptPath?: string;
  development?: DevelopmentTerminal;
  nativeTask?: import("../../lib/terminalLayout").TerminalTab["nativeTask"];
  herdrTarget?: HerdrTarget;
  active: boolean;
  visible?: boolean;
  onReady: (control: PaneControl | null) => void;
  onHerdrActivity?: (active: boolean) => void;
  paneActions?: CardMenuAction[];
}
