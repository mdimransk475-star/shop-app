export function VillageLogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="9" fill="#14532d" />
      <path
        d="M10 9.5C10 8.67157 10.6716 8 11.5 8H21.5L26 12.5V26.5C26 27.3284 25.3284 28 24.5 28H11.5C10.6716 28 10 27.3284 10 26.5V9.5Z"
        fill="#ffffff"
      />
      <path d="M21 8V13H26" fill="#bbf7d0" />
      <path
        d="M13.5 16.5H22.5M13.5 20H19.5"
        stroke="#14532d"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M17.5 25C17.5 22.8 19.3 21 21.5 21C21.5 23.2 19.7 25 17.5 25Z"
        fill="#16a34a"
      />
    </svg>
  );
}
