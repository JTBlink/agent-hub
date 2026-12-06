import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../../lib/error";
import { previewApi } from "../api";
import { usePreviewSearchEngine } from "../shared/usePreviewSearchEngine";
import { BrowserSettings } from "./BrowserSettings";
import "../preview.css";

export function PreviewFeatureSettings() {
  const { t } = useTranslation();
  const [info, setInfo] = useState<Awaited<
    ReturnType<typeof previewApi.info>
  > | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fallback = t("common.error");
  const report = (cause: unknown) => {
    setNotice("");
    setError(getErrorMessage(cause, fallback));
  };
  const engine = usePreviewSearchEngine(report);
  useEffect(() => {
    let disposed = false;
    void previewApi
      .info()
      .then((value) => {
        if (!disposed) setInfo(value);
      })
      .catch((cause) => {
        if (!disposed) setError(getErrorMessage(cause, fallback));
      });
    return () => {
      disposed = true;
    };
  }, [fallback]);
  return (
    <>
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-xs text-secondary" role="status">
          {notice}
        </p>
      )}
      <BrowserSettings
        model={{
          ...engine,
          info,
          setInfo,
          report,
          setNotice: (message) => {
            setError("");
            setNotice(message);
          },
        }}
      />
    </>
  );
}
