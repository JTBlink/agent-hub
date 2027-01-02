import { Plus } from "lucide-react";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import type { HerdrAgent } from "@app/herdr";
import { CardActionMenu } from "../CardActionMenu";
import type { ToolInfo } from "../../lib/tauri";
import { TerminalNewMenuContent } from "./TerminalNewMenuContent";

export function TerminalNewMenu({
  disabled,
  tools,
  onNew,
  onHerdr,
  onNewMarkdown,
  onHerdrSettings,
}: {
  disabled: boolean;
  tools: readonly Pick<ToolInfo, "key" | "installed">[];
  onNew: (agent?: HerdrAgent, schemeId?: string, schemeName?: string) => void;
  onHerdr?: (agent: HerdrAgent, schemeId: string, schemeName?: string) => void;
  onNewMarkdown?: () => void;
  onHerdrSettings?: () => void;
}) {
  return (
    <TerminalNewMenuButton
      actions={[]}
      renderContent={(close) => (
        <TerminalNewMenuContent
          tools={tools}
          terminalDisabled={disabled}
          onNew={onNew}
          onHerdr={onHerdr}
          onNewMarkdown={onNewMarkdown}
          onHerdrSettings={onHerdrSettings}
          close={close}
        />
      )}
    />
  );
}

export function TerminalNewMenuButton(
  props: Pick<
    ComponentProps<typeof CardActionMenu>,
    "actions" | "renderContent"
  >,
) {
  const { t } = useTranslation();
  return (
    <CardActionMenu
      {...props}
      label={t("terminal.newMenu")}
      align="start"
      className="mx-1 h-7 max-h-full self-center"
      triggerClassName="h-full w-7"
      triggerIcon={<Plus size={15} />}
    />
  );
}
