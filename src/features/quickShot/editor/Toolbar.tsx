import {
  Check,
  Copy,
  Download,
  Grid2X2,
  Highlighter,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Redo2,
  Square,
  Type,
  Undo2,
  X,
  Circle,
  Pin,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Shape } from "./render";
export type Tool = Shape["tool"] | "move";
const icons = {
  move: MousePointer2,
  rect: Square,
  ellipse: Circle,
  arrow: MoveUpRight,
  pen: PenLine,
  highlight: Highlighter,
  text: Type,
  mosaic: Grid2X2,
};
export type Action = "save" | "copy" | "pin" | "extension";
interface Props {
  extension?: import("./host").EditorHost["extension"];
  tool: Tool;
  select: (tool: Tool) => void;
  color: string;
  ink: (c: string) => void;
  undo?: () => void;
  redo?: () => void;
  confirm: Action;
  finish: (action: Action) => void;
  close: () => void;
}
export function Toolbar({
  extension,
  tool,
  select,
  color,
  ink,
  undo,
  redo,
  confirm,
  finish,
  close,
}: Props) {
  const { t } = useTranslation();
  const controls = [
    { label: t("preview.markupUndo"), icon: Undo2, run: undo },
    { label: t("preview.markupRedo"), icon: Redo2, run: redo },
    { label: t("quickShot.pin"), icon: Pin, run: () => finish("pin") },
    ...(extension
      ? [
          {
            label: extension.title,
            icon: Sparkles,
            run: () => finish("extension"),
            kind: "extension",
          },
        ]
      : []),
    { label: t("quickShot.copy"), icon: Copy, run: () => finish("copy") },
    { label: t("quickShot.save"), icon: Download, run: () => finish("save") },
    {
      label: t("common.cancel") + " (Esc)",
      icon: X,
      run: close,
      kind: "cancel",
    },
    {
      label: t("quickShot." + confirm) + " (Enter)",
      icon: Check,
      run: () => finish(confirm),
      kind: "ok",
    },
  ];
  return (
    <>
      {(Object.keys(icons) as Tool[]).map((id) => {
        const Icon = icons[id];
        const label = t(
          id === "move" || id === "mosaic"
            ? "quickShot." + id
            : "preview.markupTool." + id,
        );
        return (
          <button
            key={id}
            title={label}
            aria-label={label}
            aria-pressed={tool === id}
            onClick={() => select(tool === id ? "move" : id)}
          >
            <Icon />
          </button>
        );
      })}
      <input
        type="color"
        value={color}
        aria-label={t("preview.markupColor")}
        onChange={(e) => ink(e.target.value)}
      />
      {controls.map(({ icon: Icon, run, label, kind }) => (
        <button
          key={label}
          className={kind}
          title={label}
          aria-label={label}
          disabled={!run}
          onClick={run}
        >
          <Icon />
          {kind === "extension" && extension?.label}
        </button>
      ))}
    </>
  );
}
