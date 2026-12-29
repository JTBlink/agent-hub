import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Accessibility,
  ArrowUpRight,
  CircleCheck,
  CircleHelp,
  CircleMinus,
  FolderOpen,
  HardDrive,
  Info,
  LoaderCircle,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import {
  getSystemPermissions,
  openSystemPermissionSettings,
  type SystemPermission,
  type SystemPermissions,
} from "../../lib/systemPermissions";
import { getErrorMessage } from "../../lib/error";
import { actionButtonClass } from "./settingsStyles";
import { cn } from "../../utils";

const RETURN_RECHECK_MS = 1000;

const permissionGroups = [
  {
    key: "fileAccess",
    items: [
      { permission: "files_folders", icon: FolderOpen },
      { permission: "full_disk", icon: HardDrive },
    ],
  },
  {
    key: "externalAutomation",
    items: [
      { permission: "accessibility", icon: Accessibility },
      { permission: "screen_capture", icon: ScanLine },
    ],
  },
] as const;

const statusPresentation = {
  granted: CircleCheck,
  notGranted: CircleMinus,
  checkInSettings: CircleHelp,
  checking: LoaderCircle,
  unavailable: CircleHelp,
};

const buttonClass = cn(
  actionButtonClass,
  "min-h-11 max-w-full px-3 text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background",
);
export function PermissionSettings({
  active,
  screenCaptureRequest,
  screenCaptureOnly = false,
}: {
  active: boolean;
  screenCaptureRequest?: string;
  screenCaptureOnly?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [status, setStatus] = useState<SystemPermissions>();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [openError, setOpenError] = useState<{
    permission: SystemPermission;
    message: string;
  }>();
  const [opening, setOpening] = useState<SystemPermission>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let request = 0;
    let retry: number | undefined;
    const refresh = async (onReturn = false) => {
      if (disposed) return;
      window.clearTimeout(retry);
      const current = ++request;
      const isCurrent = () => !disposed && current === request;
      setChecking(true);
      setCheckError("");
      try {
        const value = await getSystemPermissions();
        if (!isCurrent()) return;
        setStatus(value);
        // The first preflight can run before a change in System Settings takes effect.
        if (
          onReturn &&
          ((!screenCaptureOnly && value.accessibility === false) ||
            value.screen_capture === false)
        ) {
          retry = window.setTimeout(() => void refresh(), RETURN_RECHECK_MS);
        }
      } catch (cause) {
        if (isCurrent())
          setCheckError(getErrorMessage(cause, t("common.error")));
      } finally {
        if (isCurrent()) setChecking(false);
      }
    };
    void refresh();
    const onFocus = () => void refresh(true);
    const onVisibility = () => {
      if (document.visibilityState === "visible") onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    const listener = isTauri()
      ? getCurrentWindow()
          .onFocusChanged(({ payload }) => {
            if (payload) onFocus();
          })
          .catch(() => undefined)
      : undefined;
    return () => {
      disposed = true;
      window.clearTimeout(retry);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      void listener?.then((stop) => stop?.());
    };
  }, [active, revision, t, screenCaptureRequest, screenCaptureOnly]);
  const open = async (permission: SystemPermission, revealApp = false) => {
    if (opening) return;
    setOpening(permission);
    setOpenError(undefined);
    try {
      if (revealApp) await openSystemPermissionSettings(permission, true);
      else await openSystemPermissionSettings(permission);
      if (permission === "screen_capture") setRevision((value) => value + 1);
    } catch (cause) {
      setOpenError({
        permission,
        message: revealApp
          ? t("settings.permissions.screen_capture.revealError")
          : getErrorMessage(cause, t("common.error")),
      });
    } finally {
      setOpening(undefined);
    }
  };
  const refreshButton = (
    <button
      type="button"
      className={
        screenCaptureOnly ? "app-button-ghost min-h-10 px-3" : buttonClass
      }
      disabled={checking}
      onClick={() => setRevision((value) => value + 1)}
    >
      <RefreshCw
        className={cn(
          "size-4 shrink-0",
          checking && "motion-safe:animate-spin",
        )}
        aria-hidden="true"
      />
      {t(
        checking
          ? "settings.permissions.checking"
          : "settings.permissions.refresh",
      )}
    </button>
  );
  const otherPlatform = status && status.platform !== "macos";
  return (
    <section
      className={
        screenCaptureOnly
          ? "space-y-3 outline-none [container-type:inline-size]"
          : "mx-auto w-full max-w-[54rem] space-y-6 px-3 pb-4 pt-3 [container-type:inline-size] sm:px-5"
      }
      data-initial-focus={screenCaptureOnly || undefined}
      tabIndex={screenCaptureOnly ? -1 : undefined}
      aria-labelledby={screenCaptureOnly ? undefined : id}
    >
      {!screenCaptureOnly && (
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-5">
          <div className="flex min-w-0 flex-[1_1_20rem] items-start gap-3.5">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-accent-border bg-accent-bg text-accent-light [@container(max-width:17rem)]:hidden">
              <ShieldCheck className="size-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id={id}
                className="break-words text-2xl font-semibold tracking-tight text-primary"
              >
                {t("settings.permissions.title")}
              </h2>
              <p className="mt-1 max-w-[55ch] text-sm leading-relaxed text-secondary">
                {t("settings.permissions.intro")}
              </p>
            </div>
          </div>
          {refreshButton}
        </header>
      )}
      <span className="sr-only" role="status">
        {checking
          ? t("settings.permissions.checking")
          : status && !checkError
            ? t("settings.permissions.checked")
            : ""}
      </span>
      {checkError && (
        <p
          role="alert"
          className="rounded-md bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {checkError}
        </p>
      )}
      {otherPlatform ? (
        <p className="app-panel px-4 py-3 text-sm leading-relaxed text-secondary">
          {t("settings.permissions.otherPlatform")}
        </p>
      ) : (
        <>
          {permissionGroups.map(({ key, items }) => {
            const visible = items.filter(
              ({ permission }) =>
                !screenCaptureOnly || permission === "screen_capture",
            );
            if (!visible.length) return null;
            return (
              <section
                key={key}
                aria-labelledby={screenCaptureOnly ? undefined : `${id}-${key}`}
              >
                {!screenCaptureOnly && (
                  <div className="mb-2.5 space-y-1">
                    <h3
                      id={`${id}-${key}`}
                      className="text-sm font-semibold text-secondary"
                    >
                      {t(`settings.permissions.groups.${key}`)}
                    </h3>
                    {key === "externalAutomation" && (
                      <p className="text-sm leading-relaxed text-secondary">
                        {t("settings.permissions.externalStatusNote")}
                      </p>
                    )}
                  </div>
                )}
                <div
                  className={
                    screenCaptureOnly
                      ? undefined
                      : "app-panel divide-y divide-border-subtle rounded-lg"
                  }
                >
                  {visible.map(({ permission, icon: Icon }) => {
                    const detectable =
                      permission === "accessibility" ||
                      permission === "screen_capture";
                    const granted =
                      detectable && !checkError ? status?.[permission] : null;
                    const state =
                      granted === true
                        ? "granted"
                        : granted === false
                          ? "notGranted"
                          : detectable && checkError
                            ? "unavailable"
                            : detectable && checking
                              ? "checking"
                              : "checkInSettings";
                    return (
                      <PermissionRow
                        key={permission}
                        requested={
                          permission === "screen_capture" && active
                            ? screenCaptureRequest
                            : undefined
                        }
                        dialogRefresh={
                          screenCaptureOnly ? refreshButton : undefined
                        }
                        permission={permission}
                        icon={Icon}
                        state={state}
                        opening={opening === permission}
                        disabled={status?.platform !== "macos" || !!opening}
                        error={
                          openError?.permission === permission
                            ? openError.message
                            : undefined
                        }
                        onOpen={(reveal) => void open(permission, reveal)}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}
          {!screenCaptureOnly && (
            <p className="flex max-w-[70ch] items-start gap-2.5 text-sm leading-relaxed text-secondary">
              <Info
                className="mt-0.5 size-4 shrink-0 text-accent-light"
                aria-hidden="true"
              />
              <span>{t("settings.permissions.returnNote")}</span>
            </p>
          )}
        </>
      )}
    </section>
  );
}

function PermissionRow({
  dialogRefresh,
  requested,
  permission,
  icon: Icon,
  state,
  opening,
  disabled,
  error,
  onOpen,
}: {
  dialogRefresh?: ReactNode;
  requested?: string;
  permission: SystemPermission;
  icon: LucideIcon;
  state: keyof typeof statusPresentation;
  opening: boolean;
  disabled: boolean;
  error?: string;
  onOpen: (reveal?: boolean) => void;
}) {
  const { t } = useTranslation();
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!requested) return;
    row.current?.scrollIntoView?.({ block: "center" });
    row.current?.focus({ preventScroll: true });
  }, [requested]);
  const title = dialogRefresh
    ? t("settings.permissions.screen_capture.pane")
    : t(`settings.permissions.${permission}.title`);
  const granted = state === "granted";
  const StatusIcon = statusPresentation[state];
  const ActionIcon = opening ? LoaderCircle : ArrowUpRight;

  return (
    <article
      ref={row}
      tabIndex={requested ? -1 : undefined}
      className={cn(
        "flex min-w-0 flex-wrap items-center justify-end gap-x-5 gap-y-3",
        !dialogRefresh && "px-4 py-4",
        requested &&
          state !== "granted" &&
          "rounded-md bg-accent-bg ring-1 ring-inset ring-accent-border",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-start gap-3",
          dialogRefresh
            ? "w-full rounded-lg bg-bg-secondary p-4"
            : "flex-[1_1_23rem]",
        )}
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-bg-secondary text-accent-light [@container(max-width:17rem)]:hidden">
          <Icon className="size-[1.125rem]" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h4 className="max-w-full break-words font-semibold leading-snug text-primary">
              {title}
            </h4>
            <span
              className={cn(
                "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium leading-snug",
                state === "granted"
                  ? "bg-[var(--color-success-bg)] text-success"
                  : "bg-bg-secondary text-secondary",
              )}
            >
              <StatusIcon className="size-3.5 shrink-0" aria-hidden="true" />
              {permission === "screen_capture" && state === "notGranted"
                ? t(
                    dialogRefresh
                      ? "settings.permissions.screen_capture.blocked"
                      : "settings.permissions.screen_capture.unavailable",
                  )
                : t(`settings.permissions.${state}`)}
            </span>
          </div>
          {dialogRefresh ? (
            <p className="text-sm leading-relaxed text-secondary">
              {granted ? (
                t("settings.permissions.screen_capture.ready")
              ) : (
                <strong className="block font-semibold text-primary">
                  {t("settings.permissions.screen_capture.toggle")}
                </strong>
              )}
            </p>
          ) : (
            <p className="max-w-[58ch] text-sm leading-relaxed text-secondary">
              {permission === "screen_capture" && state === "notGranted"
                ? t("settings.permissions.screen_capture.enable")
                : t(`settings.permissions.${permission}.description`)}
            </p>
          )}
          {error && (
            <p role="alert" className="break-words text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
      {permission === "screen_capture" && state === "notGranted" && (
        <details className="w-full text-sm leading-relaxed text-secondary">
          <summary className="cursor-pointer py-1 font-medium text-primary focus-visible:ring-2 focus-visible:ring-accent">
            {t("settings.permissions.screen_capture.alreadyOn")}
          </summary>
          <p className="mt-1">
            {t("settings.permissions.screen_capture.restart")}
          </p>
          <button
            type="button"
            className="app-button-ghost mt-1 px-2 py-1"
            disabled={disabled}
            onClick={() => onOpen(true)}
          >
            <FolderOpen className="size-4" aria-hidden="true" />
            {t("settings.permissions.screen_capture.reveal")}
          </button>
        </details>
      )}
      {dialogRefresh}
      {(!dialogRefresh || !granted) && (
        <button
          type="button"
          className={
            dialogRefresh
              ? "app-button-primary min-h-10 px-4 focus-visible:ring-2 focus-visible:ring-accent"
              : buttonClass
          }
          aria-label={
            dialogRefresh
              ? undefined
              : t(
                  opening
                    ? "settings.permissions.openingFor"
                    : "settings.permissions.openFor",
                  { permission: title },
                )
          }
          disabled={disabled}
          onClick={() => onOpen()}
        >
          {t(
            opening
              ? "settings.permissions.opening"
              : dialogRefresh
                ? "settings.permissions.screen_capture.openPane"
                : "settings.permissions.open",
          )}
          <ActionIcon
            className={cn(
              "size-4 shrink-0",
              opening && "motion-safe:animate-spin",
            )}
            aria-hidden="true"
          />
        </button>
      )}
    </article>
  );
}
