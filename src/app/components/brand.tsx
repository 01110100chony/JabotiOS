import type { ReactNode } from "react";

export type IconName =
  | "overview"
  | "analytics"
  | "copilot"
  | "recurrence"
  | "reconciliation"
  | "appearance"
  | "customers"
  | "intake"
  | "catalog"
  | "quotes"
  | "jobs"
  | "orders"
  | "receivables"
  | "payments"
  | "calendar"
  | "settings"
  | "arrow"
  | "plus"
  | "search"
  | "check"
  | "close"
  | "menu"
  | "logout"
  | "shield";
const paths: Record<IconName, ReactNode> = {
  analytics: <path d="M4 3v17h17M8 15l4-5 4 2 5-7M17 5h4v4" />,
  copilot: (
    <>
      <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" />
      <path d="M20 2v4m-2-2h4" />
    </>
  ),
  recurrence: (
    <path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5m-4 8a8 8 0 0 0 14 3l3-3m0 5v-5h-5M12 8v4l3 2" />
  ),
  reconciliation: (
    <>
      <path d="M4 5h12m-4-3 4 3-4 3M20 19H8m4-3-4 3 4 3M4 12h3m10 0h3" />
      <circle cx="12" cy="12" r="3" />
      <path d="m10.8 12 1 1 1.6-2" />
    </>
  ),
  appearance: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  orders: <path d="M4 4h16v16H4zM8 4v16m8-16v16M4 9h16M4 15h16" />,
  receivables: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 7h6m-6 4h6m-6 4h3" />
    </>
  ),
  payments: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M3 10h18m-6 5h3" />
    </>
  ),
  overview: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  customers: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 21v-3a6 6 0 0 1 12 0v3m2-16a3 3 0 0 1 0 6m2 10v-3a6 6 0 0 0-2-4" />
    </>
  ),
  intake: (
    <>
      <path d="M4 4h16v16H4zM4 14h4l2 3h4l2-3h4M8 8h8" />
    </>
  ),
  catalog: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />
    </>
  ),
  quotes: (
    <>
      <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h5" />
    </>
  ),
  jobs: (
    <>
      <path d="M14 6a5 5 0 0 0-6 6L3 17a3 3 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-4 4-4-4 4-4Z" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4m10-4v4M3 11h18m-13 4h2m4 0h2" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="m9 3 6 0 1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3Z" />
    </>
  ),
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  logout: (
    <>
      <path d="M9 4H4v16h5m0-8h12m-5-5 5 5-5 5" />
    </>
  ),
  shield: (
    <>
      <path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
};
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
export function Brand({ light = false }: { light?: boolean }) {
  return (
    <span className={`brand ${light ? "brand-light" : ""}`}>
      <svg
        className="brand-mark"
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
      >
        <rect width="36" height="36" rx="11" fill="currentColor" />
        <path
          d="m18 8 9 5v10l-9 5-9-5V13l9-5Zm0 0v10m-9-5 9 5 9-5m-9 5v10"
          stroke="var(--brand-line, #d5e6ac)"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
        <circle cx="29.5" cy="18" r="2" fill="var(--brand-line, #d5e6ac)" />
      </svg>
      <span>
        jaboti<span className="brand-os">OS</span>
      </span>
    </span>
  );
}
