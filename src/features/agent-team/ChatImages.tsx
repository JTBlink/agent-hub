import { useRef, useState } from "react";
import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import {
  DELIVERY_IMAGE_TYPES,
  type DraftImage,
} from "../../lib/deliveryImages";
import type { useDraftImages } from "../../hooks/useDraftImages";

type Images = ReturnType<typeof useDraftImages>;

export function AttachImages({
  images,
  focus,
}: {
  images: Images;
  focus: () => void;
}) {
  const { t } = useTranslation();
  const picker = useRef<HTMLInputElement>(null);
  const label = t(
    images.loading ? "agentSidebar.loadingImages" : "agentSidebar.addImages",
  );
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept={DELIVERY_IMAGE_TYPES}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          focus();
          void images.add(files);
        }}
      />
      <button
        className="at-link"
        type="button"
        aria-label={label}
        title={label}
        disabled={images.loading}
        onClick={() => picker.current?.click()}
      >
        {images.loading ? (
          <LoaderCircle className="motion-safe:animate-spin" size={16} />
        ) : (
          <ImagePlus size={16} />
        )}
      </button>
    </>
  );
}

export function ChatImages({
  images,
  remove,
}: {
  images: DraftImage[];
  remove?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [expanded, expand] = useState("");
  const current = images.find((image) => image.id === expanded);
  if (!images.length) return null;
  return (
    <div className="flex min-w-0 gap-2 overflow-x-auto p-1">
      {images.map(({ id, name, png }, index) => {
        const preview = t("imagePreview.expand") + " · " + name;
        const label = t("agentTeam.removeImage", { name });
        return (
          <div key={id} className="relative shrink-0">
            <button
              type="button"
              aria-label={preview}
              title={preview}
              onClick={() => expand(id)}
              className="block overflow-hidden rounded-lg border border-border-subtle"
            >
              <img
                alt={name}
                src={"data:image/png;base64," + png}
                className="h-16 w-20 object-cover"
              />
              <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/75 px-1 text-[11px] text-white">
                #{index + 1}
              </span>
            </button>
            {remove && (
              <button
                type="button"
                aria-label={label}
                title={label}
                onClick={() => remove(id)}
                className="absolute right-0.5 top-0.5 rounded-full border border-border bg-surface p-1 text-primary hover:text-danger"
              >
                <X size={12} />
              </button>
            )}
          </div>
        );
      })}
      {current && (
        <AppDialog
          title={current.name}
          onClose={() => expand("")}
          className="max-w-4xl"
        >
          <img
            src={"data:image/png;base64," + current.png}
            alt={current.name}
            className="mx-auto max-h-[calc(65vh/var(--app-scale))] max-w-full object-contain"
          />
        </AppDialog>
      )}
    </div>
  );
}
