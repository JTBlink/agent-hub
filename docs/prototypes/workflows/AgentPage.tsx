import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

export function AgentPage({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main
      className="ag-page"
      aria-label={title}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.defaultPrevented &&
          !e.nativeEvent.isComposing
        )
          close();
      }}
    >
      <header className="ag-page-head line">
        <button
          type="button"
          className="app-button-ghost line"
          onClick={close}
          aria-label="返回"
        >
          <ArrowLeft size={16} />
          返回
        </button>
        <h1 tabIndex={-1} ref={heading}>
          {title}
        </h1>
      </header>
      <div className="ag-page-scroll">
        <div className="ag-page-body">{children}</div>
      </div>
    </main>
  );
}
