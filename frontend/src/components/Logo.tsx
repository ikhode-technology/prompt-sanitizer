import { useId } from "react";

/** Brand mark: yellow→orange tile, shield with a half-redacted prompt, AI sparkle. Same art as /logo.svg. */
export default function Logo({ size = 48 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" role="img" aria-label="Prompt Sanitizer">
      <defs>
        <linearGradient id={`${id}bg`} x1="4" y1="3" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFD94A" />
          <stop offset=".5" stopColor="#FFA51E" />
          <stop offset="1" stopColor="#FF6418" />
        </linearGradient>
        <linearGradient id={`${id}sh`} x1="24" y1="9" x2="24" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#FFF1DC" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="12" fill={`url(#${id}bg)`} />
      <rect x="2.75" y="2.75" width="42.5" height="42.5" rx="11.25" stroke="#FFFFFF" strokeOpacity=".35" strokeWidth="1.5" />
      <path d="M24 9.5 35 13.6v8.3c0 7.2-4.6 13.1-11 15.9-6.4-2.8-11-8.7-11-15.9v-8.3L24 9.5Z"
        fill={`url(#${id}sh)`} stroke="#B4410A" strokeOpacity=".18" strokeWidth="1" />
      <rect x="17.5" y="18.5" width="4.5" height="3" rx="1.5" fill="#FF8A1F" />
      <rect x="23.5" y="18.5" width="7" height="3" rx="1.5" fill="#3A1A05" />
      <rect x="17.5" y="24.5" width="8" height="3" rx="1.5" fill="#3A1A05" />
      <rect x="27" y="24.5" width="3.5" height="3" rx="1.5" fill="#FF8A1F" />
      <rect x="20" y="30" width="8" height="2.4" rx="1.2" fill="#FFB547" />
      <path d="M38.5 6.5c.4 2.3 1.3 3.2 3.6 3.6-2.3.4-3.2 1.3-3.6 3.6-.4-2.3-1.3-3.2-3.6-3.6 2.3-.4 3.2-1.3 3.6-3.6Z" fill="#FFFFFF" />
    </svg>
  );
}
