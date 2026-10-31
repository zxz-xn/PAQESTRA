/**
 * Original PAQESTRA brand mark: a blue gradient circular badge with a running
 * shoe silhouette, speed lines and a pulse polyline (pace + track + sync).
 * Drawn entirely here; no third-party or platform artwork is used.
 */

interface BrandLogoProps {
  size?: number;
  className?: string;
  title?: string;
}

export function BrandLogo({ size = 36, className, title = 'PAQESTRA' }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label={title}
      focusable="false"
    >
      <defs>
        <linearGradient
          id="ps-brand-gradient"
          x1="8"
          y1="6"
          x2="56"
          y2="58"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="45%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>
        <clipPath id="ps-brand-clip">
          <circle cx="32" cy="32" r="30" />
        </clipPath>
      </defs>
      <g clipPath="url(#ps-brand-clip)">
        <circle cx="32" cy="32" r="30" fill="url(#ps-brand-gradient)" />
        <g fill="#FFFFFF">
          {/* Speed lines */}
          <rect x="7" y="27" width="11" height="2.6" rx="1.3" opacity="0.45" />
          <rect x="5" y="33" width="14" height="2.6" rx="1.3" opacity="0.68" />
          <rect x="8" y="39" width="10" height="2.6" rx="1.3" opacity="0.9" />
        </g>
        {/* Running shoe silhouette */}
        <path
          d="M22.5 35.5c0.4-4.2 3.4-7.2 7.6-7.2h3.4l2.2-3.6h4.2l0.6 4.2 4.4 2c2.6 1.2 3.6 3.4 3 6.1l-0.6 2.6H24.6c-1.5 0-2.3-1.2-2.1-4.1Z"
          fill="#FFFFFF"
        />
        {/* Sole */}
        <path
          d="M23.4 39.6h24.3l-0.6 2.5c-0.3 1.3-1.4 2.1-2.8 2.1H26.2c-1.9 0-3.2-1.2-3.2-2.9l0.4-1.7Z"
          fill="#FFFFFF"
          opacity="0.92"
        />
        {/* Two diagonal shoe stripes */}
        <g stroke="#3B82F6" strokeWidth="2" strokeLinecap="round">
          <path d="M30.5 29.2 33.4 38.4" />
          <path d="M36.4 28.4 39.1 37.6" />
        </g>
        {/* Pulse polyline */}
        <polyline
          points="11,50 18,50 22,45 26,54 30,48 37,48 40,51 53,51"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <circle
        cx="32"
        cy="32"
        r="29"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.25"
        strokeWidth="1.4"
      />
    </svg>
  );
}
