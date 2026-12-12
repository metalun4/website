// Two inks shared with the portfolio's light and dark palettes.
export function MobileMark() {
  return (
    <svg viewBox="0 0 80 72" aria-hidden="true">
      <rect x="15" y="7" width="38" height="58" rx="7" fill="var(--accent-soft)" stroke="currentColor" strokeWidth="2" />
      <path d="M29 13h10M31 59h6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="24" y="21" width="43" height="30" rx="4" fill="currentColor" />
      <path d="m30 31 2 2 4-5m-6 13 2 2 4-5m6-7h18m-18 10h12" stroke="var(--background)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ApiMark() {
  return (
    <svg viewBox="0 0 80 72" aria-hidden="true">
      <g fill="var(--accent-soft)" stroke="currentColor" strokeWidth="2">
        <rect x="12" y="9" width="56" height="22" rx="5" />
        <rect x="12" y="37" width="56" height="22" rx="5" />
        <path d="M20 16v8m5-8v8m5-8v8M20 44v8m5-8v8m5-8v8" />
      </g>
      <g fill="currentColor">
        <circle cx="58" cy="20" r="3" />
        <rect x="38" y="29" width="35" height="35" rx="8" />
      </g>
      <path d="m49 42-5 5 5 5m13-10 5 5-5 5m-4-13-5 16" fill="none" stroke="var(--background)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LemonMark() {
  return (
    <svg viewBox="0 0 80 72" aria-hidden="true">
      <path d="M24 10H11v13m45-13h13v13M11 49v13h13m32 0h13V49" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M20 48C17 34 32 18 48 20c6-5 14 1 12 8 4 16-12 31-28 29-6 4-14-1-12-9Z" fill="var(--accent-soft)" stroke="currentColor" strokeWidth="2" />
      <path d="M43 22Q23 24 23 7q18 0 20 15Zm-23 18h40c-3 11-15 19-28 17-6 4-14-1-12-9Z" fill="currentColor" />
      <path d="M6 35h68" stroke="currentColor" strokeWidth="2" />
      <path d="m30 46 3 2m4-4 3 2" stroke="var(--background)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
