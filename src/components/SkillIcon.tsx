import type { SVGProps } from "react";

/** An isometric skill block, following the reference's compact cube silhouette. */
export function SkillIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="m13 2.8 6.5 3.7a2 2 0 0 1 1 1.7v7.6a2 2 0 0 1-1 1.7L13 21.2a2 2 0 0 1-2 0l-6.5-3.7a2 2 0 0 1-1-1.7V8.2a2 2 0 0 1 1-1.7L11 2.8a2 2 0 0 1 2 0Z" />
      <path d="m3.8 7.3 8.2 4.8 8.2-4.8M12 12.1v9.4" />
      <path d="m7.8 4.6 8.4 4.9M3.5 12l8.5 4.9 8.5-4.9" />
    </svg>
  );
}
