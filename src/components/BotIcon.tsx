/** Shared silhouettes for the activity bar and the compact Bot directory. */
export function BotIcon({
  name,
  size = 24,
  className,
}: {
  name: "bot" | "bot-chat" | "bot-team";
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "bot" ? 1.65 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === "bot-team" ? (
        <>
          <rect x="6.5" y="4.5" width="11" height="9" rx="3.5" />
          <path d="M10 8.3v1.4m4-1.4v1.4" strokeWidth="2" />
          <path d="M5.5 20.5c.4-2.9 2.7-4.4 6.5-4.4s6.1 1.5 6.5 4.4" />
          <path d="M3.5 7.5a3 3 0 0 0 .5 5.6M1.5 18.5q.4-2.2 2.7-2.9M20.5 7.5a3 3 0 0 1-.5 5.6m2.5 5.4q-.4-2.2-2.7-2.9" />
        </>
      ) : (
        <>
          <circle cx="12" cy="3" r="1.6" fill="currentColor" stroke="none" />
          <path d="M12 4v2" />
          {name === "bot" ? (
            <>
              <path d="M9 6h6a5 5 0 0 1 5 5v2a5 5 0 0 1-5 5h-2.6l-4.5 3.5a.55.55 0 0 1-.9-.45v-3.47A5 5 0 0 1 4 13v-2a5 5 0 0 1 5-5Z" />
              <path d="M1.5 10.5v3m21-3v3" />
              <path d="M9.25 10.75v2.5m5.5-2.5v2.5" strokeWidth="2.3" />
            </>
          ) : (
            <>
              <path d="M7.5 6h9a5 5 0 0 1 5 5v2a5 5 0 0 1-5 5h-5l-4.1 3.2a.55.55 0 0 1-.9-.45V18a5 5 0 0 1-4-5v-2a5 5 0 0 1 5-5Z" />
              <path d="M9 11v2m6-2v2" strokeWidth="2.4" />
            </>
          )}
        </>
      )}
    </svg>
  );
}
