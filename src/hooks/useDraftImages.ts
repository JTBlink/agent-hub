import { useLayoutEffect, useRef, useState, type ClipboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../lib/error";
import {
  IMAGE_LIMIT,
  MAX_DELIVERY_IMAGES,
  readImageAsPng,
  type DraftImage,
} from "../lib/deliveryImages";

export function useDraftImages(
  items: DraftImage[],
  change: (images: DraftImage[]) => string | void,
  locked: boolean,
  scope: string,
) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const generation = useRef(0);
  const commit = useRef(change);
  // Typing while decoding must preserve the latest text, even for image-only drafts.
  useLayoutEffect(() => {
    commit.current = change;
  });
  useLayoutEffect(() => {
    const next = generation.current + 1;
    setLoading(false);
    setError("");
    return () => {
      generation.current = next;
      pending.current = false;
    };
  }, [scope]);

  const add = async (
    files: File[],
    source: "picker" | "clipboard" = "picker",
  ) => {
    if (locked || pending.current || !files.length) return;
    const remaining = MAX_DELIVERY_IMAGES - items.length;
    const limit = () =>
      setError(
        t("agentSidebar.imageCountLimit", { count: MAX_DELIVERY_IMAGES }),
      );
    if (!remaining || (source === "picker" && files.length > remaining))
      return limit();
    const current = generation.current;
    pending.current = true;
    setLoading(true);
    setError("");
    try {
      const added: DraftImage[] = [];
      const pastedImages = source === "clipboard" ? new Set<string>() : null;
      for (const file of files) {
        const png = await readImageAsPng(file, source);
        if (generation.current !== current) return;
        if (pastedImages?.has(png)) continue;
        if (added.length === remaining) return limit();
        pastedImages?.add(png);
        added.push({
          id: crypto.randomUUID(),
          name: file.name || t("agentSidebar.pastedImage"),
          png,
        });
      }
      const warning = commit.current([...items, ...added]);
      if (warning) setError(warning);
    } catch (cause) {
      if (generation.current === current)
        setError(
          t(
            getErrorMessage(cause, "") === IMAGE_LIMIT
              ? "agentSidebar.imageLimit"
              : "agentSidebar.imageInvalid",
          ),
        );
    } finally {
      if (generation.current === current) {
        pending.current = false;
        setLoading(false);
      }
    }
  };

  function onPaste(event: ClipboardEvent) {
    const clipboard = event.clipboardData;
    const files = Array.from(clipboard.files).filter(({ type }) =>
      type.startsWith("image/"),
    );
    if (!files.length) {
      for (const item of Array.from(clipboard.items ?? [])) {
        if (!item.type.startsWith("image/")) continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (!files.length) return;
    event.preventDefault();
    void add(files, "clipboard");
  }

  return {
    items,
    loading,
    pending,
    error,
    add,
    onPaste,
    remove(id: string) {
      if (locked || pending.current) return;
      setError("");
      change(items.filter((image) => image.id !== id));
    },
    clear() {
      setError("");
      change([]);
    },
  };
}
