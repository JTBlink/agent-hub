import { memo } from "react";
import { MarkdownContent } from "../../components/MarkdownContent";
import { MarkdownLink } from "../../components/MarkdownLink";
import { CopyTextButton } from "../../components/CopyTextButton";
import { useText } from "./text";

// Render provider output as text/Markdown, never fetch an image or open a local path on render.
export const ChatAnswer = memo(function ChatAnswer({ text }: { text: string }) {
  const t = useText();
  return (
    <div className="at-answer at-text" aria-live="polite">
      <MarkdownContent
        content={text}
        className="max-w-none"
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, title, children }) => (
            <MarkdownLink webOnly href={href} title={title}>
              {children}
            </MarkdownLink>
          ),
          pre: ({ node, children }) => {
            const code = node?.children[0];
            const raw =
              code?.type === "element"
                ? code.children
                    .map((c) => (c.type === "text" ? c.value : ""))
                    .join("")
                : "";
            return (
              <div className="at-code">
                <div className="at-code-tools">
                  <CopyTextButton
                    text={raw}
                    label={t("copyCode")}
                    copiedMessage={t("copiedCode")}
                  />
                </div>
                <pre>{children}</pre>
              </div>
            );
          },
        }}
      />
    </div>
  );
});
