import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { prepareAgentDeliveryPacket } from "../lib/agentDeliveryPacket";
import { getErrorMessage } from "../lib/error";
import {
  IMAGE_LIMIT,
  MAX_DELIVERY_IMAGES,
  readImageAsPng,
} from "../lib/deliveryImages";

interface DraftImage {
  id: string;
  name: string;
  png: string;
}

export function useAgentSidebarImages(locked: boolean) {
  const { t } = useTranslation();
  const [items, setItems] = useState<DraftImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const mounted = useRef(false);
  const packet = useRef<{ text: string; contextPath: string } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const add = async (
    files: File[],
    source: "picker" | "clipboard" = "picker",
  ) => {
    if (locked || pending.current || !files.length) return;
    const remaining = MAX_DELIVERY_IMAGES - items.length;
    if (remaining === 0 || (source === "picker" && files.length > remaining)) {
      setError(
        t("agentSidebar.imageCountLimit", { count: MAX_DELIVERY_IMAGES }),
      );
      return;
    }
    pending.current = true;
    setLoading(true);
    setError("");
    try {
      const added: DraftImage[] = [];
      const pastedImages = source === "clipboard" ? new Set<string>() : null;
      for (const file of files) {
        const png = await readImageAsPng(file, source);
        if (pastedImages?.has(png)) continue;
        if (added.length === remaining) {
          setError(
            t("agentSidebar.imageCountLimit", { count: MAX_DELIVERY_IMAGES }),
          );
          return;
        }
        pastedImages?.add(png);
        added.push({
          id: crypto.randomUUID(),
          name: file.name || t("agentSidebar.pastedImage"),
          png,
        });
      }
      if (mounted.current) {
        packet.current = null;
        setItems((current) => [...current, ...added]);
      }
    } catch (cause) {
      const oversized = getErrorMessage(cause, "") === IMAGE_LIMIT;
      if (mounted.current)
        setError(
          t(
            oversized ? "agentSidebar.imageLimit" : "agentSidebar.imageInvalid",
          ),
        );
    } finally {
      pending.current = false;
      if (mounted.current) setLoading(false);
    }
  };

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

  return {
    items,
    loading,
    pending,
    error,
    add,
    preparePrompt,
    remove(id: string) {
      if (locked) return;
      packet.current = null;
      setError("");
      setItems((current) => current.filter((image) => image.id !== id));
    },
    clear() {
      packet.current = null;
      setError("");
      setItems([]);
    },
  };
}
