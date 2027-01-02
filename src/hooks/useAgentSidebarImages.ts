import { useRef, useState } from "react";
import { prepareAgentDeliveryPacket } from "../lib/agentDeliveryPacket";
import type { DraftImage } from "../lib/deliveryImages";
import { useDraftImages } from "./useDraftImages";

export function useAgentSidebarImages(locked: boolean) {
  const [items, setItems] = useState<DraftImage[]>([]);
  const packet = useRef<{ text: string; contextPath: string } | null>(null);
  const images = useDraftImages(
    items,
    (next) => {
      packet.current = null;
      setItems(next);
    },
    locked,
    "sidebar",
  );

  const preparePrompt = async (text: string) => {
    if (!items.length) return text;
    // Reuse the files when the same draft is retried.
    if (packet.current?.text !== text) {
      const imageNames = items.map(
        ({ name }, index) => `${index + 1}. ${JSON.stringify(name)}`,
      );
      const context = [text, "## Attached image names", imageNames.join("\n")]
        .filter(Boolean)
        .join("\n\n");
      const prepared = await prepareAgentDeliveryPacket(
        context,
        items.map(({ png }) => png),
      );
      packet.current = { text, contextPath: prepared.context_path };
    }
    return `Read the user's request and inspect the attached images listed in ${JSON.stringify(packet.current.contextPath)}.`;
  };

  return { ...images, preparePrompt };
}
