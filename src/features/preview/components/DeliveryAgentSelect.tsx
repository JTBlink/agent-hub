import { useTranslation } from "react-i18next";
import { AgentSelect } from "../../../components/AgentSelect";
import type { AgentDeliveryChoice } from "../../../lib/agentDelivery";

export function DeliveryAgentSelect({
  agents,
  value,
  disabled,
  onChange,
}: {
  agents: AgentDeliveryChoice[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="preview-delivery-agent">
      <AgentSelect
        label={t("preview.launchAgent")}
        menuTitle={t("preview.launchAgent")}
        title={t("preview.launchAgent")}
        agents={agents}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}
