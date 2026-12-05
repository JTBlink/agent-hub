import type { SVGProps } from "react";

/** Shared pickaxe and sparkle mark for Skill entry points. */
export function SkillIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="M11.4 8.9 3 17.5a1.7 1.7 0 0 0 2.4 2.4l9-9.2" />
      <path d="M6.6 6.7 8.1 3c.2-.5.7-.7 1.2-.5 6.9 2.2 12.1 7.7 12 15.2-2.7-5.1-8.2-8.9-14.7-11Z" />
      <path
        d="M15.4 15.4 16.6 17.9 19.1 19.1 16.6 20.2 15.4 22.7 14.3 20.2 11.8 19.1 14.3 17.9Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
