import type { PharmacyCity } from "@/lib/pharmacy-cities";

export function CityMark({ city }: { city: PharmacyCity }) {
  return (
    <svg width="44" height="48" viewBox="0 0 44 48" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {city === "izmir" ? (
        <>
          <path d="M22 2v4m-6 6 6-6 6 6m-11 0v5h10v-5M14 17h16l-2 3v13H16V20l-2-3Z" fill="var(--accent-soft)" />
          <circle cx="22" cy="24" r="3.8" fill="var(--surface)" />
          <path d="M22 21.7V24l1.4.9M10 43V33h24v10M7 33h30M8 43h28M12 33q0-6 4-6m12 0q4 0 4 6M18 43v-4a4 4 0 0 1 8 0v4m-12-6v3m16-3v3M19 13v1m6-1v1" />
        </>
      ) : (
        <>
          <path d="M14 43V25h16v18m-18-23L22 5l10 15Z" fill="var(--accent-soft)" />
          <path d="M22 2v3M10 20h24l-3 5H13l-3-5Zm4-3h16m-13 3v5m5-5v5m5-5v5m-10 4v2m5-2v2m5-2v2m-10 4v2m10-2v2m-7 6v-6a2 2 0 0 1 4 0v6M9 43h26" />
        </>
      )}
      <path d="M3 43h4m30 0h4" />
    </svg>
  );
}
