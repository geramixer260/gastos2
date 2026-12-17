const ICON_PATHS = {
  bag: <><path d="M5 8h14l-1 13H6L5 8Z" /><path d="M9 8a3 3 0 0 1 6 0" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
  car: <><path d="m5 11 1.5-5h11L19 11" /><path d="M3 11h18v7H3zM6 18v2m12-2v2M6 14h2m8 0h2" /></>,
  chart: <><path d="M4 19V5m0 14h17" /><path d="M8 15v-4m4 4V7m4 8v-6m4 6V4" /></>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5" /><path d="M5 17v4h14v-4" /></>,
  filter: <><path d="M4 7h16M7 12h10m-7 5h4" /><circle cx="8" cy="7" r="2" /><circle cx="15" cy="12" r="2" /></>,
  food: <><path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3v18m0-18c-2 2-3 5-3 8h6c0-3-1-6-3-8Z" /></>,
  home: <><path d="m3 10 9-7 9 7v10H3V10Z" /><path d="M9 20v-6h6v6" /></>,
  medical: <><path d="M12 3v18M3 12h18" /></>,
  pie: <><path d="M12 3v9h9A9 9 0 1 1 12 3Z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15V3.5Z" /></>,
  receipt: <><path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Z" /><path d="M8 8h8M8 12h8M8 16h4" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  ticket: <><path d="M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6V5Z" /><path d="M12 8v2m0 4v2" /></>,
  utility: <><path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z" /></>,
  groceries: <><path d="M4 9h16l-2 11H6L4 9Z" /><path d="m8 9 4-6 4 6M8 13v3m4-3v3m4-3v3" /></>,
};

export default function Icon({ name, size = 18, className }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name] || ICON_PATHS.receipt}
    </svg>
  );
}
