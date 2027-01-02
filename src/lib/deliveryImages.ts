export interface DraftImage {
  id: string;
  name: string;
  png: string;
}

export const DELIVERY_IMAGE_TYPES = "image/png,image/jpeg,image/webp";
export const MAX_DELIVERY_IMAGES = 20;
export const INVALID_IMAGE = "DELIVERY_IMAGE_INVALID";
export const IMAGE_LIMIT = "DELIVERY_IMAGE_LIMIT";

const MAX_IMAGE_SIZE = 3 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 32_000_000;
const MAX_CLIPBOARD_FILE_SIZE = 32 * 1024 * 1024;

export function isDeliveryImage(file: File): boolean {
  return DELIVERY_IMAGE_TYPES.split(",").includes(file.type);
}

export async function readImageAsPng(
  file: File,
  source: "picker" | "clipboard" = "picker",
): Promise<string> {
  if (!isDeliveryImage(file)) throw new Error(INVALID_IMAGE);
  const clipboard = source === "clipboard";
  if (file.size > (clipboard ? MAX_CLIPBOARD_FILE_SIZE : MAX_IMAGE_SIZE))
    throw new Error(IMAGE_LIMIT);
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement("canvas");
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(INVALID_IMAGE));
      image.src = url;
    });
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > MAX_IMAGE_PIXELS
    )
      throw new Error(IMAGE_LIMIT);
    const context = canvas.getContext("2d");
    if (!context) throw new Error(INVALID_IMAGE);
    // Keep the original dimensions whenever the PNG fits the delivery packet.
    for (let scale = 1; scale >= 0.125; scale *= 0.75) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/png").split(",")[1];
      if (!data) throw new Error(INVALID_IMAGE);
      if (data.length <= MAX_IMAGE_SIZE) return data;
      if (!clipboard) break;
    }
    throw new Error(IMAGE_LIMIT);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    image.onload = null;
    image.onerror = null;
    image.src = "";
    URL.revokeObjectURL(url);
  }
}
