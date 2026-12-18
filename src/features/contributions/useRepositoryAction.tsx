import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { repositoryPlatformUrl } from "../../lib/platformLinks";

export function useRepositoryAction() {
  const { t } = useTranslation();
  return (host: string, repository: string) => {
    const url = repositoryPlatformUrl({ host, repository });
    if (!url) return undefined;
    return {
      label: `${t("tasks.openInBrowser")} · ${repository}`,
      icon: <ExternalLink size={13} aria-hidden="true" />,
      onSelect: () => {
        void openUrl(url).catch(() => toast.error(t("preview.openLinkFailed")));
      },
    };
  };
}
