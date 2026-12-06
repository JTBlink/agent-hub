import type { SVGProps } from "react";

/** Open, three-stroke application mark for the workbench activity bar. */
export function ApplicationManagementIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="m4.9 19 9.2-14.2M10.3 5l1.5 2.4m2.1 3.2 5.2 8.4M3.9 14.8h15.9" />
    </svg>
  );
}
