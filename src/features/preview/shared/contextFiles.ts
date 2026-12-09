import {
  IMAGE_LIMIT,
  MAX_DELIVERY_IMAGES,
  isDeliveryImage,
  readImageAsPng,
} from "../../../lib/deliveryImages";
import type { Annotation } from "./session";

export type ContextInput = Pick<
  Annotation,
  "selector" | "text" | "screenshot" | "contextKind"
>;
const TEXT_EXTENSIONS =
  /\.(txt|md|mdx|json|jsonl|log|csv|yaml|yml|toml|xml|html|css|js|jsx|ts|tsx|rs|py|sh|sql|ini|conf)$/i;

/** Read only explicitly selected files; keep binary data out of text context. */
export async function readContextFiles(files: File[]): Promise<ContextInput[]> {
  if (files.length > MAX_DELIVERY_IMAGES)
    throw new Error("PREVIEW_ANNOTATION_LIMIT");
  const inputs: ContextInput[] = [];
  for (const file of files) {
    if (isDeliveryImage(file)) {
      const screenshot = await readImageAsPng(file).catch((error: unknown) => {
        throw new Error(
          error instanceof Error && error.message === IMAGE_LIMIT
            ? "PREVIEW_CONTEXT_FILE_LIMIT"
            : "PREVIEW_CONTEXT_FILE_INVALID",
        );
      });
      inputs.push({
        selector: file.name,
        text: "",
        contextKind: "image",
        screenshot,
      });
    } else {
      if (!file.type.startsWith("text/") && !TEXT_EXTENSIONS.test(file.name))
        throw new Error("PREVIEW_CONTEXT_FILE_INVALID");
      if (file.size > 64 * 1024) throw new Error("PREVIEW_CONTEXT_FILE_LIMIT");
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        );
      } catch {
        throw new Error("PREVIEW_CONTEXT_FILE_INVALID");
      }
      if (text.includes("\0")) throw new Error("PREVIEW_CONTEXT_FILE_INVALID");
      inputs.push({ selector: file.name, text, contextKind: "file" });
    }
  }
  return inputs;
}
