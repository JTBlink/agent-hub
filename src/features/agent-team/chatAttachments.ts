import { prepareAgentDeliveryPacket } from "../../lib/agentDeliveryPacket";
import type { DraftImage } from "../../lib/deliveryImages";
import type { Text } from "./text";

export async function prepareChatImages(images: DraftImage[], t: Text) {
  const packet = await prepareAgentDeliveryPacket(
    "",
    images.map(({ png }) => png),
  ).catch(() => {
    throw new Error(t("imageFailed"));
  });
  if (
    packet?.attachments?.length !== images.length ||
    packet.attachments.some((path) => !path)
  )
    throw new Error(t("imageFailed"));
  return packet.attachments;
}
