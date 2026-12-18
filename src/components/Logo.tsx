interface LogoProps {
  size?: number;
  className?: string;
}

export function Logo({ size = 28, className = '' }: LogoProps) {
  if (size <= 18) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <rect width="16" height="16" rx="3.5" fill="#09090F" />
        <path
          d="M3.5 12.5 L8 3 L12.5 12.5"
          stroke="#7C3AED"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="8" cy="9.5" r="1.4" fill="#A78BFA" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="28" fill="#09090F" />
      <path
        d="M32 98 L58 34 L64 46 L70 34 L96 98"
        stroke="#7C3AED"
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="64" cy="74" r="7.5" fill="#7C3AED" />
      <line x1="48" y1="74" x2="55" y2="74" stroke="#A78BFA" strokeWidth="4" strokeLinecap="round" />
      <line x1="73" y1="74" x2="80" y2="74" stroke="#A78BFA" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
