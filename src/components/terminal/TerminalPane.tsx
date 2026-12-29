import { FloatingClipboard } from "../FloatingClipboard";
import { claimPaneViewer, resumeOrLaunchPane } from "./corePaneLaunch";
import {
  isHerdrCoreTarget,
  isHerdrTuiTarget,
} from "../../integrations/herdr/contracts";
import { bindTerminalWebLinks } from "./terminalWebLinks";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { createTerminalOutput, decodeTerminalOutput } from "./terminalOutput";
import { createTerminalRenderer } from "./terminalRenderer";
import {
  bindTerminalPaste,
  bindTerminalSelectionCopy,
  bindTerminalSelectionMouse,
  terminalSelectionKeyHandler,
} from "./terminalClipboard";
import { TerminalContextMenu } from "./TerminalContextMenu";
import { createTerminalGraphics } from "./terminalGraphics";
import {
  copyTerminalText,
  pasteTerminalClipboard,
  rememberTerminalClipboardText,
} from "./terminalNativeClipboard";
import { toast } from "sonner";
import { bindTerminalTextInput } from "./terminalKeyboard";
import { useTranslation } from "react-i18next";
import * as api from "../../lib/tauri";
import type { HerdrTarget } from "@app/herdr";
import { getErrorMessage } from "../../lib/error";
import { herdrAgentLabel } from "@app/herdr";
import { createTerminalInputQueue } from "../../lib/terminalInput";
import {
  terminalAppearance,
  terminalDisplay,
  terminalTheme,
} from "./terminalAppearance";
import { loadTerminalFonts } from "../../fonts";
import { remeasureTerminalFont } from "./terminalFonts";
import "@xterm/xterm/css/xterm.css";

import type { PaneControl, TerminalPaneProps } from "./terminalPaneTypes";
export type { PaneControl } from "./terminalPaneTypes";
import { localViewerTurn } from "./viewerTurn";
import { useViewedTurn } from "../../hooks/useViewedTurn";

/** Owns one emulator and one PTY. Visibility changes never recreate either. */
export function TerminalPane({
  appearance,
  remoteTurn,
  paneLaunch,
  trace,
  projectId,
  createSession,
  onExit,
  onStartError,
  onScreen,
  worktreePath,
  agent,
  nativeAgent,
  agentCoreSession,
  launchSchemeId,
  quickLaunch,
  scriptPath,
  development,
  nativeTask,
  herdrTarget,
  active,
  visible = true,
  onReady,
  onHerdrActivity,
  paneActions,
}: TerminalPaneProps) {
  const { t } = useTranslation();
  const element = useRef<HTMLDivElement>(null);
  const emulator = useRef<Terminal | null>(null);
  const copyNow = useRef<() => void>(() => {});
  const pasteNow = useRef<() => void>(() => {});
  const fitNow = useRef<() => void>(() => {});
  const focusNow = useRef<() => void>(() => {});
  const callback = useRef(onReady);
  const activityCallback = useRef(onHerdrActivity);
  const exitCallback = useRef(onExit);
  const startErrorCallback = useRef(onStartError);
  const screenCallback = useRef(onScreen);
  const activeRef = useRef(active);
  const visibleRef = useRef(visible);
  const showNow = useRef<() => void>(() => {});
  const translate = useRef(t);
  const generation = useRef(0);
  const launch = useRef({ projectId, worktreePath, herdrTarget, trace });
  const liveControl = useRef<PaneControl | null>(null);
  const attachmentKey = isHerdrCoreTarget(herdrTarget)
    ? (herdrTarget?.terminal_id ?? "")
    : (herdrTarget?.session ?? "");
  // The native TUI owns its workspace selection. Keep its client PTY alive
  // when the app routes to another checkout in the same TUI session.
  const tui = isHerdrTuiTarget(herdrTarget);
  const restartProject = tui ? undefined : projectId;
  const restartPath = tui ? undefined : worktreePath;
  useLayoutEffect(() => {
    launch.current = { projectId, worktreePath, herdrTarget, trace };
    if (liveControl.current && herdrTarget)
      liveControl.current.herdrTarget = herdrTarget;
  }, [projectId, worktreePath, herdrTarget, trace]);
  useLayoutEffect(() => {
    translate.current = t;
  }, [t]);
  useLayoutEffect(() => {
    activeRef.current = active;
    visibleRef.current = visible;
    callback.current = onReady;
    activityCallback.current = onHerdrActivity;
    exitCallback.current = onExit;
    startErrorCallback.current = onStartError;
    screenCallback.current = onScreen;
  }, [
    active,
    visible,
    onReady,
    onHerdrActivity,
    onExit,
    onStartError,
    onScreen,
  ]);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [viewer, setViewer] = useState<PaneControl | null>(null);
  const [exitCode, setExitCode] = useState<number | null>(null);
  useViewedTurn(
    element,
    visible && viewer && exitCode === null
      ? (remoteTurn ?? localViewerTurn(appearance, viewer))
      : undefined,
  );
  useEffect(() => {
    if (!element.current) return;
    const lifecycle = generation;
    const currentGeneration = ++lifecycle.current;
    const node = element.current;
    const terminal = new Terminal({
      ...terminalAppearance(getComputedStyle(document.documentElement)),
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: false,
    });
    const readScreen = (unwrap = false) => {
      const buffer = terminal.buffer.active;
      let text = "";
      for (let row = 0; row < terminal.rows; row++) {
        const line = buffer.getLine(buffer.viewportY + row);
        if (row && !(unwrap && line?.isWrapped)) text += "\n";
        text += line?.translateToString(true) ?? "";
      }
      return text;
    };
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(node);
    const unbindSelectionMouse = bindTerminalSelectionMouse(node, terminal);
    const unbindWebLinks = bindTerminalWebLinks(terminal, () =>
      toast.error(translate.current("preview.openLinkFailed")),
    );
    const keyboard = bindTerminalTextInput(node, terminal);
    emulator.current = terminal;
    let disposed = false;
    // Claim a pending launch before font loading. A viewer that unmounts
    // before the response arrives must not keep the process alive.
    const localLaunch =
      !createSession &&
      !attachmentKey &&
      !development &&
      !nativeTask &&
      !scriptPath &&
      paneLaunch
        ? claimPaneViewer(paneLaunch)
        : undefined;
    const copySelection = async () => {
      const text = terminal.getSelection();
      if (!text || disposed) return false;
      try {
        await copyTerminalText(text);
        if (disposed) return false;
        toast.success(translate.current("terminal.selectionCopied"), {
          id: "terminal-selection-copy",
        });
        return true;
      } catch (reason) {
        if (!disposed)
          toast.error(
            getErrorMessage(
              reason,
              translate.current("terminal.clipboardFailed"),
            ),
          );
        return false;
      }
    };
    copyNow.current = copySelection;
    let unbindSelectionCopy: (() => void) | undefined;
    const clipboard = bindTerminalPaste(
      node,
      terminal,
      (isCurrent) => pasteTerminalClipboard(terminal, isCurrent),
      (reason) =>
        toast.error(
          getErrorMessage(
            reason,
            translate.current("terminal.clipboardFailed"),
          ),
        ),
    );
    const paste = () => {
      if (!visibleRef.current || disposed) return;
      terminal.focus();
      // Toolbar and menu clicks target the selected pane even if WebKit
      // leaves DOM focus on the control that requested the paste.
      clipboard.request(() => visibleRef.current && activeRef.current);
    };
    pasteNow.current = paste;
    const handleClipboard = (event: Event) => {
      event.preventDefault();
      if (!visibleRef.current || !activeRef.current || disposed) return;
      const action = (event as CustomEvent).detail;
      if (action === "copy") void copySelection();
      if (action === "paste") paste();
    };
    node.addEventListener("workbench-clipboard", handleClipboard);
    const renderer = createTerminalRenderer(terminal);
    let fontsReady = false;
    let sessionId: string | null = null;
    let preserveCore = false;
    let pendingAck = 0;
    let appliedSize: api.TerminalSize | null = null;
    // The PTY can be created before attach succeeds. Wait for xterm to
    // parse the viewer's first output, whichever callback arrives first.
    let parsed = false;
    let ended = false;
    let viewing = false;
    const output = createTerminalOutput(
      (bytes, parsed) => graphics.write(bytes, parsed),
      (seq) => {
        if (sessionId) void api.ackTerminal(sessionId, seq).catch(fail);
        else pendingAck = seq;
      },
      () => {
        if (!parsed) {
          parsed = true;
          if (viewing && !disposed) setViewer(liveControl.current);
        }
        screenCallback.current?.(readScreen(true));
      },
    );
    let frame = 0;
    let revision = 0;
    const fail = (reason: unknown) => {
      if (disposed) return;
      development?.failed(reason);
      nativeTask?.failed(reason);
      if (!disposed)
        setError(getErrorMessage(reason, translate.current("terminal.error")));
    };
    const inputQueue = createTerminalInputQueue(fail, () =>
      fail(new Error(translate.current("terminal.inputFull"))),
    );
    const graphics = createTerminalGraphics(terminal, (reply) =>
      inputQueue.enqueue(reply),
    );
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (
          disposed ||
          !fontsReady ||
          !visibleRef.current ||
          !node.getBoundingClientRect().width ||
          !node.getBoundingClientRect().height
        )
          return;
        fit.fit();
        const size = { rows: terminal.rows, cols: terminal.cols };
        if (
          sessionId &&
          (appliedSize?.rows !== size.rows || appliedSize?.cols !== size.cols)
        ) {
          appliedSize = size;
          void api.resizeTerminal(sessionId, size).catch((reason) => {
            if (appliedSize === size) appliedSize = null;
            fail(reason);
          });
        }
      });
    };
    fitNow.current = measure;
    showNow.current = () => {
      const shown = fontsReady && visibleRef.current;
      terminal.options.cursorBlink = shown;
      if (!shown) terminal.blur();
      renderer.setVisible(shown);
      if (visibleRef.current) measure();
    };
    const focus = () => {
      if (!document.querySelector('[aria-modal="true"]')) terminal.focus();
    };
    focusNow.current = focus;
    const recolor = () => {
      const styles = getComputedStyle(document.documentElement);
      terminal.options = terminalAppearance(styles);
      terminal.options.theme = terminalTheme(styles);
      measure();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    const theme = new MutationObserver(recolor);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    const redrawFonts = () => {
      if (disposed || !fontsReady) return;
      remeasureTerminalFont(terminal);
      renderer.redraw();
      measure();
    };
    document.fonts?.addEventListener("loadingdone", redrawFonts);
    recolor();
    const input = terminal.onData((data) => {
      if (disposed) return;
      revision += 1;
      inputQueue.enqueue(data);
    });
    const selectionKeys = terminalSelectionKeyHandler(terminal, copySelection);
    terminal.attachCustomKeyEventHandler((event) =>
      keyboard.handle(event, selectionKeys),
    );
    void loadTerminalFonts()
      .catch((reason) => {
        // CSS provides fallback fonts; this does not indicate a PTY failure.
        if (!disposed)
          console.warn(
            "Terminal font preload failed; using fallback fonts",
            reason,
          );
      })
      .then(() => {
        if (disposed) return;
        remeasureTerminalFont(terminal);
        fontsReady = true;
        showNow.current();
        if (
          node.getBoundingClientRect().width &&
          node.getBoundingClientRect().height
        )
          fit.fit();
        const size = { rows: terminal.rows, cols: terminal.cols };
        const onEvent = (event: api.TerminalEvent) => {
          if (disposed) return;
          if (event.kind === "output") {
            output.enqueue(decodeTerminalOutput(event.data), event.seq);
          } else if (event.kind === "herdr_activity") {
            activityCallback.current?.(event.active);
          } else if (event.kind === "exit") {
            ended = true;
            viewing = false;
            setViewer(null);
            output.whenDrained(() => {
              activityCallback.current?.(false);
              setExitCode(event.code);
              exitCallback.current?.(event.code);
              development?.failed(
                new Error(translate.current("fileTree.developmentExited")),
              );
            });
          } else {
            ended = true;
            viewing = false;
            setViewer(null);
            fail(new Error(event.message));
          }
        };
        const request = launch.current;
        let restoredTarget: HerdrTarget | undefined;
        const create = (target?: HerdrTarget) => {
          restoredTarget = target;
          return api.createTerminal(
            request.projectId,
            size,
            onEvent,
            request.worktreePath,
            agent,
            target ?? (attachmentKey ? request.herdrTarget : undefined),
            scriptPath,
            development?.launch,
            nativeTask?.prompt,
            nativeAgent,
            launchSchemeId,
            terminalDisplay(terminal.options.theme ?? {}),
            agentCoreSession,
            quickLaunch,
            target
              ? { ...request.trace, source: "restore", shortcut: undefined }
              : request.trace,
          );
        };
        const session = createSession
          ? createSession(size, onEvent)
          : localLaunch
            ? resumeOrLaunchPane(
                localLaunch,
                create,
                () => new Error(translate.current("herdr.scopeChanged")),
              )
            : create();
        return session
          .then((session) => {
            if (!session) return;
            if (disposed) {
              void api
                .closeTerminal(
                  session.id,
                  !!session.core_terminal && !!localLaunch?.state.viewer,
                )
                .catch(() => {});
              return;
            }
            sessionId = session.id;
            preserveCore = !!session.core_terminal;
            // The launch response also identifies newly created HC panes.
            if (
              !session.core_terminal &&
              !isHerdrCoreTarget(request.herdrTarget)
            )
              unbindSelectionCopy = bindTerminalSelectionCopy(
                node,
                terminal,
                copySelection,
              );
            appliedSize = size;
            development?.started();
            nativeTask?.started();
            setStarted(true);
            if (session.core_terminal?.launch_warning)
              setError(session.core_terminal.launch_warning);
            inputQueue.connect((data) => api.writeTerminal(session.id, data));
            liveControl.current = {
              sessionId,
              cwd: session.cwd,
              focus,
              inputRevision: () => revision,
              ownsFocus: (target) =>
                target instanceof Node && node.contains(target),
              tryQuickLaunch: (request, projectId) =>
                inputQueue.canLaunch()
                  ? api.quickLaunchInPane(
                      session.id,
                      request,
                      projectId,
                      restoredTarget ??
                        (attachmentKey
                          ? launch.current.herdrTarget
                          : undefined),
                    )
                  : Promise.resolve(false),
              clear: () => {
                graphics.clear();
                terminal.clear();
              },
              read: readScreen,
              paste,
              pasteImage: () => {
                if (
                  disposed ||
                  ended ||
                  session.exited ||
                  !visibleRef.current ||
                  !activeRef.current
                )
                  return false;
                terminal.focus();
                terminal.input("\x16", true);
                return true;
              },
              pasteText: (text) => {
                if (disposed || !visibleRef.current || !activeRef.current)
                  return;
                terminal.paste(text);
                rememberTerminalClipboardText(text);
              },
              herdrTarget:
                restoredTarget ??
                (attachmentKey ? launch.current.herdrTarget : undefined),
              coreTerminal: session.core_terminal,
              closeOwnedCore: preserveCore
                ? () => {
                    sessionId = null;
                    return api.closeTerminal(session.id);
                  }
                : undefined,
            };
            if (!ended) setExitCode(null);
            viewing =
              !ended &&
              !session.exited &&
              (!!createSession ||
                preserveCore ||
                isHerdrCoreTarget(liveControl.current.herdrTarget));
            if (parsed && viewing) setViewer(liveControl.current);
            callback.current(liveControl.current);
            if (pendingAck)
              void api.ackTerminal(sessionId, pendingAck).catch(fail);
            measure();
            if (activeRef.current) focus();
          })
          .catch((error) => {
            localLaunch?.failed(error);
            fail(error);
            if (!disposed) startErrorCallback.current?.();
          });
      })
      .catch(fail)
      .finally(localLaunch?.settled);
    return () => {
      disposed = true;
      localLaunch?.release();
      queueMicrotask(() => {
        if (lifecycle.current === currentGeneration)
          development?.failed(
            new Error(translate.current("fileTree.developmentExited")),
          );
      });
      emulator.current = null;
      copyNow.current = () => {};
      pasteNow.current = () => {};
      unbindSelectionMouse();
      unbindSelectionCopy?.();
      liveControl.current = null;
      setViewer(null);
      activityCallback.current?.(false);
      callback.current(null);
      cancelAnimationFrame(frame);
      observer.disconnect();
      theme.disconnect();
      document.fonts?.removeEventListener("loadingdone", redrawFonts);
      input.dispose();
      keyboard.dispose();
      node.removeEventListener("workbench-clipboard", handleClipboard);
      clipboard.dispose();
      inputQueue.dispose();
      output.dispose();
      graphics.dispose();
      showNow.current = () => {};
      renderer.dispose();
      unbindWebLinks();
      terminal.dispose();
      if (sessionId)
        void api.closeTerminal(sessionId, preserveCore).catch(() => {});
    };
  }, [
    paneLaunch,
    restartProject,
    createSession,
    restartPath,
    agent,
    nativeAgent,
    agentCoreSession,
    launchSchemeId,
    quickLaunch,
    attachmentKey,
    scriptPath,
    development,
    nativeTask,
  ]);
  useEffect(() => {
    showNow.current();
  }, [visible]);
  useEffect(() => {
    if (active) {
      fitNow.current();
      focusNow.current();
    }
  }, [active]);
  function pasteHistory(text?: string) {
    const terminal = emulator.current;
    if (!terminal) return;
    requestAnimationFrame(() => {
      if (
        terminal !== emulator.current ||
        !visibleRef.current ||
        !activeRef.current
      )
        return;
      if (text === undefined) return pasteNow.current();
      terminal.focus();
      terminal.paste(text);
      rememberTerminalClipboardText(text);
    });
  }
  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {visible && active && <FloatingClipboard onPasteHistory={pasteHistory} />}
      {agent && !started && !error && (
        <div role="status" className="px-2 py-1 text-xs text-muted">
          {t("terminal.startingAgent", { agent: herdrAgentLabel(agent) })}
        </div>
      )}
      {error && (
        <div role="alert" className="px-2 text-xs text-danger">
          {error}
        </div>
      )}
      <div
        ref={element}
        className="terminal-emulator min-h-0 flex-1 overflow-hidden"
        // Keep mouse handling in xterm (including TUI mouse reporting).
        onContextMenu={(event) => event.preventDefault()}
      />
      <TerminalContextMenu
        target={element}
        terminal={emulator}
        attachedTui={!!herdrTarget && !isHerdrCoreTarget(herdrTarget)}
        paneActions={paneActions}
        onCopy={() => copyNow.current()}
        onPaste={() => pasteNow.current()}
      />
      {exitCode !== null && (
        <div role="status" className="px-2 text-xs text-muted">
          {t("terminal.exited", { code: exitCode })}
        </div>
      )}
    </div>
  );
}
